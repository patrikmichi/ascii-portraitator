package renderhost

import (
	"errors"
	"os"
	"os/exec"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// endWithParent has Chrome start suspended, so that contain has it before it
// can start a process of its own. A program that dies between the two leaves a
// suspended Chrome: os/exec cannot name a job for a process to start in.
func endWithParent(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = new(syscall.SysProcAttr)
	}
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_SUSPENDED
}

// contain puts a suspended process in a job object and lets it run. What it
// starts belongs to the job too, and ends with it. A process that no job takes
// runs without one. One that has been waited for is left alone: its ID may be
// another program's by now.
func contain(process *os.Process) {
	var stuck error
	// The ID stays the process's while the handle is held.
	_ = process.WithHandle(func(handle uintptr) {
		println("PROBE", process.Pid, "job:", said(holdInJob(windows.Handle(handle))))
		stuck = resume(uint32(process.Pid))
	})
	if stuck != nil {
		_ = process.Kill() // it would stay suspended
	}
}

// holdInJob puts the process in a new job object, and closes the job when the
// process has exited. Windows then ends what the process started, as it does
// when this program dies and its handles close.
func holdInJob(process windows.Handle) (err error) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = windows.CloseHandle(job)
		}
	}()
	// The call takes the address as a number, so the value must not move.
	limits := new(windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION)
	var pinner runtime.Pinner
	pinner.Pin(limits)
	defer pinner.Unpin()
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, err := windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(limits)), uint32(unsafe.Sizeof(*limits))); err != nil {
		return err
	}
	// The waiter keeps a handle of its own, past the one the caller lends.
	var waited windows.Handle
	self := windows.CurrentProcess()
	if err := windows.DuplicateHandle(self, process, self, &waited, 0, false, windows.DUPLICATE_SAME_ACCESS); err != nil {
		return err
	}
	if err := windows.AssignProcessToJobObject(job, process); err != nil {
		_ = windows.CloseHandle(waited)
		return err
	}
	go func() {
		_, _ = windows.WaitForSingleObject(waited, windows.INFINITE)
		println("PROBE closed job:", said(windows.CloseHandle(job)))
		_ = windows.CloseHandle(waited)
	}()
	return nil
}

// resume lets the threads of a suspended process run.
func resume(pid uint32) error {
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPTHREAD, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(snapshot)
	entry := windows.ThreadEntry32{Size: uint32(unsafe.Sizeof(windows.ThreadEntry32{}))}
	resumed := false
	for err = windows.Thread32First(snapshot, &entry); err == nil; err = windows.Thread32Next(snapshot, &entry) {
		if entry.OwnerProcessID != pid {
			continue
		}
		thread, err := windows.OpenThread(windows.THREAD_SUSPEND_RESUME, false, entry.ThreadID)
		if err != nil {
			return err
		}
		_, err = windows.ResumeThread(thread)
		_ = windows.CloseHandle(thread)
		if err != nil {
			return err
		}
		resumed = true
	}
	if !resumed {
		return errors.New("the process has no thread")
	}
	return nil
}

func said(err error) string {
	if err == nil {
		return "ok"
	}
	return err.Error()
}
