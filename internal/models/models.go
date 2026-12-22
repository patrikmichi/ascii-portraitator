// Package models manages the folder of a user's own cutout models: one
// <id>.onnx with <id>.json for each.
package models

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxModelBytes       = 1 << 30
	maxDescriptionBytes = 64 << 10
	maxLabelRunes       = 100
	maxInputSize        = 4096

	modelExt       = ".onnx"
	descriptionExt = ".json"
	lockName       = ".lock"
)

var (
	ErrNotFound = errors.New("there is no model with this ID")
	ErrExists   = errors.New("a model with this ID already exists")
)

// Without dots and separators an ID is always a plain file name.
var idPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`)

// Description is what the editor needs to run a model.
type Description struct {
	ID        string     `json:"id"`
	Label     string     `json:"label"`
	InputSize int        `json:"inputSize"`
	Mean      [3]float64 `json:"mean"`
	Std       [3]float64 `json:"std"`
	// Output says what the model's numbers are, "opacity" or "logits". Empty
	// leaves that to the editor.
	Output string `json:"output,omitempty"`
	// Revision changes with the model file, so that a stored copy of an earlier
	// one is not used. List sets it, Add ignores it.
	Revision string `json:"revision"`
}

var errOutput = errors.New(`output must be "opacity" or "logits"`)

func (d Description) validate() error {
	if !idPattern.MatchString(d.ID) {
		return errors.New("the ID must be 1 to 64 letters, digits, - or _, starting with a letter or digit")
	}
	if strings.TrimSpace(d.Label) == "" || utf8.RuneCountInString(d.Label) > maxLabelRunes || strings.ContainsFunc(d.Label, unicode.IsControl) {
		return fmt.Errorf("label must be 1 to %d printable characters", maxLabelRunes)
	}
	if d.InputSize < 1 || d.InputSize > maxInputSize {
		return fmt.Errorf("inputSize must be from 1 to %d", maxInputSize)
	}
	for i := range 3 {
		if math.IsNaN(d.Mean[i]) || math.IsInf(d.Mean[i], 0) {
			return errors.New("mean must be three numbers")
		}
		// The comparison also refuses NaN.
		if !(d.Std[i] > 0) || math.IsInf(d.Std[i], 0) {
			return errors.New("std must be three numbers above zero")
		}
	}
	if d.Output != "" && d.Output != "opacity" && d.Output != "logits" {
		return errOutput
	}
	return nil
}

// Folder is a model folder. It need not exist until a model is added. Every file
// is reached through os.Root, so that no name or symbolic link leads outside it.
type Folder struct {
	dir      string
	maxModel int64
}

// New returns the model folder at dir.
func New(dir string) *Folder {
	return &Folder{dir: dir, maxModel: maxModelBytes}
}

// DefaultDir is the model folder in the user's data directory.
func DefaultDir() (string, error) {
	data, err := dataDir()
	if err != nil {
		return "", fmt.Errorf("find the user data directory: %w", err)
	}
	return filepath.Join(data, "portraitator", "models"), nil
}

func dataDir() (string, error) {
	switch runtime.GOOS {
	case "windows":
		// Models are large, so they stay out of the roaming profile.
		return os.UserCacheDir()
	case "darwin":
		return os.UserConfigDir()
	}
	if dir := os.Getenv("XDG_DATA_HOME"); filepath.IsAbs(dir) {
		return dir, nil
	}
	home, err := os.UserHomeDir()
	return filepath.Join(home, ".local", "share"), err
}

// List returns the models in ID order. A model that cannot be used is left out
// and reported in broken.
func (f *Folder) List() (models []Description, broken []error, err error) {
	models = []Description{}
	root, err := os.OpenRoot(f.dir)
	if errors.Is(err, fs.ErrNotExist) {
		return models, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	defer root.Close()

	entries, err := fs.ReadDir(root.FS(), ".")
	if err != nil {
		return nil, nil, err
	}
	for _, entry := range entries {
		id, ok := strings.CutSuffix(entry.Name(), descriptionExt)
		if !ok {
			continue
		}
		model, err := f.describe(root, id)
		if err != nil {
			broken = append(broken, fmt.Errorf("model %q: %w", id, err))
			continue
		}
		models = append(models, model)
	}
	return models, broken, nil
}

// describe reads the description of a model whose file is also usable.
func (f *Folder) describe(root *os.Root, id string) (Description, error) {
	if !idPattern.MatchString(id) {
		return Description{}, ErrNotFound
	}
	file, err := openRegular(root, id+descriptionExt, maxDescriptionBytes)
	if err != nil {
		return Description{}, err
	}
	defer file.Close()

	// Slices of pointers tell a missing number or a null apart from zero.
	var read struct {
		Label     string     `json:"label"`
		InputSize int        `json:"inputSize"`
		Mean      []*float64 `json:"mean"`
		Std       []*float64 `json:"std"`
		// Raw tells an absent field apart from a null or an empty string.
		Output json.RawMessage `json:"output"`
	}
	decoder := json.NewDecoder(io.LimitReader(file, maxDescriptionBytes))
	if err := decoder.Decode(&read); err != nil {
		return Description{}, fmt.Errorf("read %s: %w", id+descriptionExt, err)
	}
	if _, err := decoder.Token(); err != io.EOF {
		return Description{}, fmt.Errorf("%s has content after its object", id+descriptionExt)
	}
	mean, meanOK := three(read.Mean)
	std, stdOK := three(read.Std)
	if !meanOK || !stdOK {
		return Description{}, errors.New("mean and std must each have three numbers")
	}
	model := Description{ID: id, Label: read.Label, InputSize: read.InputSize, Mean: mean, Std: std}
	if read.Output != nil {
		if err := json.Unmarshal(read.Output, &model.Output); err != nil || model.Output == "" {
			return Description{}, errOutput
		}
	}
	if err := model.validate(); err != nil {
		return Description{}, err
	}
	info, err := statRegular(root, id+modelExt, f.maxModel)
	if err != nil {
		return Description{}, err
	}
	if info.Size() == 0 {
		return Description{}, errors.New("the model file is empty")
	}
	// Reading the file to hash it would make every listing slow.
	model.Revision = fmt.Sprintf("%x-%x", info.Size(), info.ModTime().UnixNano())
	return model, nil
}

func three(values []*float64) (numbers [3]float64, ok bool) {
	if len(values) != len(numbers) {
		return numbers, false
	}
	for i, value := range values {
		if value == nil {
			return numbers, false
		}
		numbers[i] = *value
	}
	return numbers, true
}

func statRegular(root *os.Root, name string, limit int64) (fs.FileInfo, error) {
	info, err := root.Stat(name)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, fmt.Errorf("%s is missing: %w", name, ErrNotFound)
	}
	if err != nil {
		return nil, err
	}
	// Opening a pipe would wait for a writer.
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("%s is not a regular file", name)
	}
	if info.Size() > limit {
		return nil, fmt.Errorf("%s is larger than %d bytes", name, limit)
	}
	return info, nil
}

func openRegular(root *os.Root, name string, limit int64) (*os.File, error) {
	if _, err := statRegular(root, name, limit); err != nil {
		return nil, err
	}
	return root.Open(name)
}

// Open returns the ONNX file of a listed model. The caller closes it.
func (f *Folder) Open(id string) (*os.File, error) {
	root, err := os.OpenRoot(f.dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	defer root.Close()

	if _, err := f.describe(root, id); err != nil {
		return nil, err
	}
	return openRegular(root, id+modelExt, f.maxModel)
}

// Add copies an ONNX model into the folder under model.ID.
func (f *Folder) Add(model Description, onnx io.Reader) error {
	if err := model.validate(); err != nil {
		return err
	}
	description, err := json.MarshalIndent(struct {
		Label     string     `json:"label"`
		InputSize int        `json:"inputSize"`
		Mean      [3]float64 `json:"mean"`
		Std       [3]float64 `json:"std"`
		Output    string     `json:"output,omitempty"`
	}{model.Label, model.InputSize, model.Mean, model.Std, model.Output}, "", "  ")
	if err != nil {
		return err
	}

	if err := os.MkdirAll(f.dir, 0o700); err != nil {
		return err
	}
	root, err := os.OpenRoot(f.dir)
	if err != nil {
		return err
	}
	defer root.Close()

	// Spares the copy. The check that counts is the one under the lock.
	if err := vacant(root, model.ID); err != nil {
		return err
	}
	// Both files are copied in full before either gets its name, so that the
	// lock is held only for the naming.
	staged, err := stage(root, onnx, f.maxModel)
	if err != nil {
		return err
	}
	defer func() { _ = root.Remove(staged) }() // gone once renamed
	stagedDescription, err := stage(root, bytes.NewReader(description), maxDescriptionBytes)
	if err != nil {
		return err
	}
	defer func() { _ = root.Remove(stagedDescription) }()

	held, err := lock(root)
	if err != nil {
		return err
	}
	defer held.Close()
	if err := vacant(root, model.ID); err != nil {
		return err
	}
	// The description comes last: it is what makes the model appear.
	if err := root.Rename(staged, model.ID+modelExt); err != nil {
		return err
	}
	return root.Rename(stagedDescription, model.ID+descriptionExt)
}

// vacant returns ErrExists when a model has the ID. A model file without a
// description, left by an interrupted Add, does not take it.
func vacant(root *os.Root, id string) error {
	_, err := root.Lstat(id + descriptionExt)
	switch {
	case err == nil:
		return ErrExists
	case errors.Is(err, fs.ErrNotExist):
		return nil
	}
	return err
}

// lock waits until no other call, in this process or another, is changing which
// models the folder has. Closing the file releases the lock, and so does the end
// of the process, so a crash leaves nothing locked.
func lock(root *os.Root) (*os.File, error) {
	file, err := root.OpenFile(lockName, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	if err := lockFile(file); err != nil {
		_ = file.Close()
		return nil, fmt.Errorf("lock the model folder: %w", err)
	}
	return file, nil
}

// stage copies the whole of source to a temporary file and returns its name. On
// error it leaves nothing behind.
func stage(root *os.Root, source io.Reader, limit int64) (name string, err error) {
	temporary := ".add-" + rand.Text() + ".tmp"
	file, err := root.OpenFile(temporary, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", err
	}
	defer func() {
		if err != nil {
			_ = file.Close() // may be closed already
			_ = root.Remove(temporary)
		}
	}()

	written, err := io.Copy(file, io.LimitReader(source, limit+1))
	switch {
	case err != nil:
		return "", err
	case written > limit:
		return "", fmt.Errorf("the model is larger than %d bytes", limit)
	case written == 0:
		return "", errors.New("the model file is empty")
	}
	if err := file.Sync(); err != nil {
		return "", err
	}
	return temporary, file.Close()
}

// Remove deletes a model, usable or not.
func (f *Folder) Remove(id string) error {
	if !idPattern.MatchString(id) {
		return ErrNotFound
	}
	root, err := os.OpenRoot(f.dir)
	if errors.Is(err, fs.ErrNotExist) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	defer root.Close()

	held, err := lock(root)
	if err != nil {
		return err
	}
	defer held.Close()

	found := false
	// The description first: without it the model is no longer listed.
	for _, name := range []string{id + descriptionExt, id + modelExt} {
		switch err := root.Remove(name); {
		case err == nil:
			found = true
		case !errors.Is(err, fs.ErrNotExist):
			return err
		}
	}
	if !found {
		return ErrNotFound
	}
	return nil
}
