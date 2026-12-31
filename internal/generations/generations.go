// Package generations runs image generations one at a time and keeps their
// records and pictures in a folder that only the user can read. A generation
// belongs to the app and not to a browser tab, so a reload loses nothing.
//
// One open copy of the app at a time changes the folder: the one that holds its
// lock. Another copy can read what is there.
package generations

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
)

// State is where a generation is.
type State string

const (
	Running    State = "running"
	Done       State = "done"
	Failed     State = "failed"
	Cancelling State = "cancelling"
	Cancelled  State = "cancelled"
)

const (
	recordExt  = ".json"
	pictureExt = ".image"
	// Files are written under this and a number, and then given their name.
	partPrefix = "new-"
	lockName   = ".lock"

	interrupted = "The app stopped before the result arrived. " + fal.MayCharge
)

// The names this store gives to files that a crash can leave behind.
var (
	partName    = regexp.MustCompile(`^` + partPrefix + `[0-9]+$`)
	pictureName = regexp.MustCompile(`^([A-Z2-7]{26})` + regexp.QuoteMeta(pictureExt) + `$`)
)

var (
	ErrBusy     = errors.New("another picture is being generated")
	ErrNotFound = errors.New("there is no generation with this ID")
	ErrRunning  = errors.New("the generation is still running")
	ErrClosed   = errors.New("the app is closing")
	// ErrElsewhere means that another open copy of the app holds the folder.
	ErrElsewhere = errors.New("another open copy of the app is handling images")
)

// Generation is one request and what became of it. The pictures that were sent
// are not kept.
type Generation struct {
	ID       string    `json:"id"`
	State    State     `json:"state"`
	Endpoint string    `json:"endpoint"`
	Prompt   string    `json:"prompt"`
	Size     string    `json:"size,omitempty"`
	Images   int       `json:"images"`
	Price    fal.Price `json:"price"`
	Created  time.Time `json:"created"`
	Error    string    `json:"error,omitempty"`
	// Type is the media type of the result, once there is one.
	Type string `json:"type,omitempty"`
}

// Store holds the generations. It is safe for concurrent use.
type Store struct {
	dir    string
	client *fal.Client
	log    *slog.Logger

	// ctx ends when the store is closed, which cancels the running generation.
	ctx    context.Context
	cancel context.CancelFunc
	work   sync.WaitGroup

	mu sync.Mutex
	// lock is the locked file of the folder, or nil while another copy has it.
	lock *os.File
	list map[string]*Generation
	// busy is true from a reservation until its generation has ended.
	busy bool
	// stop cancels the running generation, whose ID is active.
	stop   chan struct{}
	active string
}

// Open returns the store in dir, which it makes. Unless another copy of the app
// has the folder, a generation that an earlier run did not finish has failed.
func Open(dir string, client *fal.Client, log *slog.Logger) (*Store, error) {
	if log == nil {
		log = slog.Default()
	}
	s := &Store{dir: dir, client: client, log: log}
	s.ctx, s.cancel = context.WithCancel(context.Background())
	if err := s.prepareDir(); err != nil {
		return nil, err
	}
	if err := s.own(); errors.Is(err, ErrElsewhere) {
		_, err := s.load()
		return s, err
	} else if err != nil {
		return nil, err
	}
	return s, nil
}

// own takes the folder for this store, unless it has it already, and then puts
// in order what an earlier owner left. s.mu is held, or s not yet shared.
func (s *Store) own() error {
	if s.lock != nil {
		return nil
	}
	if s.ctx.Err() != nil {
		return ErrClosed
	}
	file, err := os.OpenFile(filepath.Join(s.dir, lockName), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return fmt.Errorf("open the lock of the results folder: %w", err)
	}
	locked, err := tryLock(file)
	if !locked {
		_ = file.Close()
		if err != nil {
			return fmt.Errorf("lock the results folder: %w", err)
		}
		return ErrElsewhere
	}
	unreadable, err := s.load()
	if err != nil {
		_ = file.Close()
		return err
	}
	for _, name := range unreadable {
		s.log.Warn("generation left out", "file", name)
	}
	s.lock = file
	for _, record := range s.list {
		if record.State == Running || record.State == Cancelling {
			record.State, record.Error = Failed, interrupted
			if err := s.save(*record); err != nil {
				s.log.Warn("update a generation", "id", record.ID, "error", err)
			}
		}
	}
	s.sweep()
	return nil
}

// load reads the records of the folder and names the files it cannot read.
func (s *Store) load() (unreadable []string, err error) {
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return nil, fmt.Errorf("read the results folder: %w", err)
	}
	list := map[string]*Generation{}
	for _, entry := range entries {
		id, ok := strings.CutSuffix(entry.Name(), recordExt)
		if !ok || !entry.Type().IsRegular() {
			continue
		}
		data, err := os.ReadFile(filepath.Join(s.dir, entry.Name()))
		var record Generation
		if err == nil {
			err = json.Unmarshal(data, &record)
		}
		if err != nil || record.ID != id {
			unreadable = append(unreadable, entry.Name())
			continue
		}
		list[id] = &record
	}
	s.list = list
	return unreadable, nil
}

// sweep removes files half written and pictures without a record.
func (s *Store) sweep() {
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		s.log.Warn("clean the results folder", "error", err)
		return
	}
	for _, entry := range entries {
		left := partName.MatchString(entry.Name())
		if picture := pictureName.FindStringSubmatch(entry.Name()); picture != nil {
			// A record that cannot be read still claims its picture.
			_, err := os.Lstat(filepath.Join(s.dir, picture[1]+recordExt))
			left = errors.Is(err, fs.ErrNotExist)
		}
		if left && entry.Type().IsRegular() {
			if err := os.Remove(filepath.Join(s.dir, entry.Name())); err != nil {
				s.log.Warn("clean the results folder", "error", err)
			}
		}
	}
}

// follow brings a store that does not own the folder up to date: it takes the
// folder over when it is free, and else reads what the owner wrote. s.mu is held.
func (s *Store) follow() {
	if s.lock != nil || s.ctx.Err() != nil {
		return
	}
	err := s.own()
	if errors.Is(err, ErrElsewhere) {
		_, err = s.load()
	}
	if err != nil {
		s.log.Warn("read the results folder", "error", err)
	}
}

// Close cancels the running generation, waits until it has ended and gives up
// the folder.
func (s *Store) Close() {
	s.mu.Lock()
	s.cancel()
	s.mu.Unlock()
	s.work.Wait()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.lock != nil {
		_ = s.lock.Close()
		s.lock = nil
	}
}

// Reservation is the place for the one generation that may run. It is taken
// before the pictures are read, so that a request that cannot run costs nothing.
type Reservation struct {
	store   *Store
	started bool
}

// Reserve takes the place, or returns ErrBusy or ErrElsewhere.
func (s *Store) Reserve() (*Reservation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.own(); err != nil {
		return nil, err
	}
	if s.busy {
		return nil, ErrBusy
	}
	s.busy = true
	return &Reservation{store: s}, nil
}

// Release gives the place back, unless a generation was started in it.
func (r *Reservation) Release() {
	if r.started {
		return
	}
	r.store.mu.Lock()
	defer r.store.mu.Unlock()
	r.store.busy = false
}

// Start records the job and sends it. It fails without sending anything when the
// record cannot be written, as a paid result could then not be kept.
func (r *Reservation) Start(job *fal.Job, price fal.Price) (Generation, error) {
	s := r.store
	record := Generation{
		ID: rand.Text(), State: Running, Endpoint: job.Endpoint, Prompt: job.Prompt, Size: job.Size,
		Images: job.Images, Price: price, Created: time.Now().UTC(),
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil {
		return Generation{}, ErrClosed
	}
	if err := s.prepareDir(); err != nil {
		return Generation{}, err
	}
	if err := s.save(record); err != nil {
		return Generation{}, err
	}
	s.list[record.ID] = &record
	s.stop, s.active = make(chan struct{}), record.ID
	r.started = true
	s.work.Add(1)
	go s.run(record.ID, job, s.stop)
	return record, nil
}

func (s *Store) run(id string, job *fal.Job, stop <-chan struct{}) {
	defer s.work.Done()
	start := time.Now()
	picture, err := s.client.Generate(s.ctx, job, stop)
	if err == nil {
		err = s.write(id+pictureExt, picture.Data)
		if err != nil {
			s.log.Error("save a generated picture", "id", id, "error", err)
			err = &fal.Error{Message: "The result could not be saved on this computer. " + fal.MayCharge}
		}
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	record := s.list[id]
	var failure *fal.Error
	switch {
	case err == nil:
		record.State, record.Type = Done, picture.Type
	case errors.Is(err, fal.ErrUnconfirmed):
		record.State, record.Error = Cancelled, fal.MayCharge
	case errors.Is(err, fal.ErrStopped):
		record.State = Cancelled
	case errors.As(err, &failure):
		record.State, record.Error = Failed, failure.Message
	default:
		// The app is closing.
		record.State, record.Error = Cancelled, interrupted
	}
	log := s.log.With("id", id, "endpoint", record.Endpoint, "state", record.State, "duration", time.Since(start).Round(time.Millisecond))
	if record.State == Failed {
		log.Warn("fal generation failed", "error", record.Error)
	} else {
		log.Info("fal generation")
	}
	if err := s.save(*record); err != nil {
		s.log.Error("save a generation", "id", id, "error", err)
	}
	// The place is free by the time anyone can see that the generation ended.
	s.busy, s.stop, s.active = false, nil, ""
}

// List returns the generations, the newest first.
func (s *Store) List() []Generation {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.follow()
	list := make([]Generation, 0, len(s.list))
	for _, record := range s.list {
		list = append(list, *record)
	}
	slices.SortFunc(list, func(a, b Generation) int { return b.Created.Compare(a.Created) })
	return list
}

// Get returns one generation.
func (s *Store) Get(id string) (Generation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.follow()
	record, ok := s.list[id]
	if !ok {
		return Generation{}, ErrNotFound
	}
	return *record, nil
}

// File opens the picture of a generation that is done.
func (s *Store) File(id string) (*os.File, Generation, error) {
	record, err := s.Get(id)
	if err != nil || record.State != Done {
		return nil, Generation{}, ErrNotFound
	}
	// The ID is one of a record, so it names no file elsewhere.
	file, err := os.Open(filepath.Join(s.dir, record.ID+pictureExt))
	if err != nil {
		return nil, Generation{}, fmt.Errorf("open a generated picture: %w", err)
	}
	return file, record, nil
}

// Cancel asks the running generation to stop. One that has ended stays as it is.
func (s *Store) Cancel(id string) (Generation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.own(); err != nil {
		return Generation{}, err
	}
	record, ok := s.list[id]
	if !ok {
		return Generation{}, ErrNotFound
	}
	if id == s.active && record.State == Running {
		record.State = Cancelling
		close(s.stop)
		if err := s.save(*record); err != nil {
			s.log.Error("save a generation", "id", id, "error", err)
		}
	}
	return *record, nil
}

// Delete removes a generation that has ended, and its picture.
func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.own(); err != nil {
		return err
	}
	record, ok := s.list[id]
	switch {
	case !ok:
		return ErrNotFound
	case id == s.active:
		return ErrRunning
	}
	for _, ext := range []string{pictureExt, recordExt} {
		if err := os.Remove(filepath.Join(s.dir, record.ID+ext)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("delete a generation: %w", err)
		}
	}
	delete(s.list, id)
	return nil
}

func (s *Store) prepareDir() error {
	if err := os.MkdirAll(s.dir, 0o700); err != nil {
		return fmt.Errorf("make the results folder: %w", err)
	}
	// The folder may have been there with wider permissions.
	if err := os.Chmod(s.dir, 0o700); err != nil {
		return fmt.Errorf("protect the results folder: %w", err)
	}
	return nil
}

func (s *Store) save(record Generation) error {
	data, err := json.Marshal(record)
	if err != nil {
		return fmt.Errorf("encode a generation: %w", err)
	}
	return s.write(record.ID+recordExt, data)
}

// write replaces a file as a whole, readable by the user only.
func (s *Store) write(name string, data []byte) error {
	file, err := os.CreateTemp(s.dir, partPrefix+"*")
	if err != nil {
		return err
	}
	_, err = file.Write(data)
	// Without this a power cut can leave the new name on an empty file.
	err = errors.Join(err, file.Sync(), file.Close())
	if err == nil {
		err = os.Rename(file.Name(), filepath.Join(s.dir, name))
	}
	if err != nil {
		_ = os.Remove(file.Name())
	}
	return err
}
