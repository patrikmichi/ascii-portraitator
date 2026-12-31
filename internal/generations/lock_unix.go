//go:build !windows

package generations

import (
	"errors"
	"os"
	"syscall"
)

// tryLock takes an exclusive lock that lasts until the file is closed, which the
// system also does when the program ends. It is false when another holds it.
func tryLock(file *os.File) (bool, error) {
	err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
	if errors.Is(err, syscall.EWOULDBLOCK) {
		return false, nil
	}
	return err == nil, err
}
