//go:build !windows

package models

import (
	"os"
	"syscall"
)

// lockFile waits for an exclusive lock that lasts until the file is closed.
func lockFile(file *os.File) error {
	return syscall.Flock(int(file.Fd()), syscall.LOCK_EX)
}
