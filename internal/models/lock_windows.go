package models

import (
	"os"
	"syscall"
	"unsafe"
)

var lockFileEx = syscall.NewLazyDLL("kernel32.dll").NewProc("LockFileEx")

// lockFile waits for an exclusive lock that lasts until the file is closed.
func lockFile(file *os.File) error {
	const exclusive = 2
	var from syscall.Overlapped
	// Any range does, as long as every caller locks the same one.
	ok, _, err := lockFileEx.Call(file.Fd(), exclusive, 0, 1, 0, uintptr(unsafe.Pointer(&from)))
	if ok == 0 {
		return err
	}
	return nil
}
