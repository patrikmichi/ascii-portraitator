package renderhost

import (
	"os/exec"
	"syscall"
)

// endWithParent makes the kernel end Chrome when this program dies without
// closing it.
func endWithParent(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = new(syscall.SysProcAttr)
	}
	cmd.SysProcAttr.Pdeathsig = syscall.SIGKILL
}
