//go:build !linux && !windows

package renderhost

import "os/exec"

// endWithParent has nothing to ask of this system.
func endWithParent(*exec.Cmd) {}
