package renderhost

import (
	"bufio"
	"os"
	"os/exec"
	"strconv"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// The processes that Chrome starts go with it: when the host ends them, and when
// the program that holds them is killed.
func TestWhatChromeStartsGoesWithIt(t *testing.T) {
	for _, kind := range []string{"parent", "keeper"} {
		t.Run(kind, func(t *testing.T) {
			cmd := exec.Command(os.Args[0], "--"+kind)
			cmd.Env = append(os.Environ(), standInKind+"="+kind)
			output, err := cmd.StdoutPipe()
			if err != nil {
				t.Fatal(err)
			}
			// "parent" is contained by this test, "keeper" contains one itself.
			if kind == "parent" {
				endWithParent(cmd)
			}
			if err := cmd.Start(); err != nil {
				t.Fatal(err)
			}
			defer func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }()
			end := func() { _ = cmd.Process.Kill() }
			if kind == "parent" {
				end = contain(cmd.Process)
				defer end()
			}
			line, err := bufio.NewReader(output).ReadString('\n')
			if err != nil {
				t.Fatal(err)
			}
			pid, err := strconv.Atoi(line[:len(line)-1])
			if err != nil {
				t.Fatal(err)
			}
			// The handle is taken while the process lives, so it cannot be another's.
			helper, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
			if err != nil {
				t.Fatal(err)
			}
			defer windows.CloseHandle(helper)

			end()
			state, err := windows.WaitForSingleObject(helper, uint32((10 * time.Second).Milliseconds()))
			if state != windows.WAIT_OBJECT_0 {
				t.Fatalf("the process it started still runs: %v %v", state, err)
			}
		})
	}
}
