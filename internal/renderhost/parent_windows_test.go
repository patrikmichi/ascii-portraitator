package renderhost

import (
	"bufio"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// The processes that Chrome starts go with it: when it exits, and when the
// program that holds it is killed.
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
			// Each is then killed.
			if kind == "parent" {
				endWithParent(cmd)
			}
			if err := cmd.Start(); err != nil {
				t.Fatal(err)
			}
			defer func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }()
			if kind == "parent" {
				contain(cmd.Process)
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

			if err := cmd.Process.Kill(); err != nil {
				t.Fatal(err)
			}
			state, err := windows.WaitForSingleObject(helper, uint32((10 * time.Second).Milliseconds()))
			if state != windows.WAIT_OBJECT_0 {
				t.Fatalf("the process it started still runs: %v %v", state, err)
			}
		})
	}
}

// The profile of a Chrome that was closed goes, also when a process it started
// still held a file in it.
func TestProfileGoesWithWhatChromeStarted(t *testing.T) {
	host, _ := withStandIn(t, "holds")
	temp := t.TempDir()
	t.Setenv("TMP", temp)
	t.Setenv("TEMP", temp)
	if err := host.startBrowser(t.Context()); err != nil {
		t.Fatal(err)
	}
	profiles := filepath.Join(temp, "chromedp-runner*")
	if found, err := filepath.Glob(profiles); len(found) != 1 {
		t.Fatalf("profiles: %v %v", found, err)
	}
	host.stopBrowser()
	if left, err := filepath.Glob(profiles); len(left) != 0 {
		t.Fatalf("profiles left: %v %v", left, err)
	}
}
