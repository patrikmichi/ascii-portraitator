package renderhost

import (
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"sync"
	"syscall"
	"time"
)

const (
	// How often a starting Chrome is looked at, and how long one that is gone has
	// to be reported by the pipe, which tells more about it.
	exitPoll  = 20 * time.Millisecond
	exitGrace = 500 * time.Millisecond

	// The most of what Chrome prints that an error repeats.
	maxOutput = 8 << 10
)

// watchExit calls gone when the process has ended before limit and ready has not
// been closed a while after. A helper of Chrome that lives on keeps the pipe
// open, so the pipe alone does not tell. A process that ends at the limit was
// killed for not answering.
func watchExit(process *os.Process, limit time.Time, ready <-chan struct{}, gone func()) {
	tick := time.NewTicker(exitPoll)
	defer tick.Stop()
	for !ended(process) {
		select {
		case <-ready:
			return
		case <-tick.C:
		}
	}
	if !time.Now().Before(limit) {
		return
	}
	select {
	case <-ready:
	case <-time.After(exitGrace):
		gone()
	}
}

// ended reports whether a process has exited and been waited for. Signal 0
// reaches nothing; Windows reports a released handle as invalid.
func ended(process *os.Process) bool {
	err := process.Signal(syscall.Signal(0))
	return errors.Is(err, os.ErrProcessDone) || errors.Is(err, syscall.EINVAL)
}

// missing reports whether there is no program at path. Running one gives the same
// error when its interpreter or loader is what is missing.
func missing(path string) bool {
	_, err := exec.LookPath(path)
	return errors.Is(err, fs.ErrNotExist) || errors.Is(err, exec.ErrNotFound)
}

// head keeps the first bytes written to it.
type head struct {
	mu   sync.Mutex
	data []byte
}

func (h *head) Write(p []byte) (int, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.data = append(h.data, p[:min(len(p), maxOutput-len(h.data))]...)
	return len(p), nil
}

func (h *head) String() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return string(h.data)
}
