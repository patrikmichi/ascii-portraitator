package renderhost

import (
	"errors"
	"strconv"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// describeLeft logs what Windows knows of each process that stayed: one that has ended may still be
// listed, which its exit code and wait state tell apart from one that runs.
func describeLeft(t *testing.T, left map[string]string) {
	parents, threads := map[uint32]uint32{}, map[uint32]uint32{}
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err == nil {
		entry := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
		for err = windows.Process32First(snapshot, &entry); err == nil; err = windows.Process32Next(snapshot, &entry) {
			parents[entry.ProcessID], threads[entry.ProcessID] = entry.ParentProcessID, entry.Threads
		}
		_ = windows.CloseHandle(snapshot)
	}
	// The list ends with this error; any other leaves processes out of it.
	if !errors.Is(err, windows.ERROR_NO_MORE_FILES) {
		t.Logf("the list of processes is not whole, so one not listed may still be there: %v", err)
	}
	for id := range left {
		n, _ := strconv.Atoi(id)
		pid := uint32(n)
		_, listed := parents[pid]
		process, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.SYNCHRONIZE, false, pid)
		if err != nil {
			t.Logf("process %d listed %v threads %d parent %d: open: %v", pid, listed, threads[pid], parents[pid], err)
			continue
		}
		var code uint32
		codeErr := windows.GetExitCodeProcess(process, &code)
		state, _ := windows.WaitForSingleObject(process, 0)
		t.Logf("process %d listed %v threads %d parent %d exit code %d (%v) wait state %d", pid, listed, threads[pid], parents[pid], code, codeErr, state)
		_ = windows.CloseHandle(process)
	}
}
