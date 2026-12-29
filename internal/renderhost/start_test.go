package renderhost

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/chromedp/chromedp"
)

// The test binary stands in for Chrome when it is started as one. standInKind
// says how it behaves, and standInStarts names the file that counts its starts.
const (
	standInKind   = "PORTRAITATOR_STAND_IN"
	standInStarts = "PORTRAITATOR_STAND_IN_STARTS"
)

// standIn fails to start, hangs, or answers enough of the protocol on the pipe
// to be taken for a browser. An "orphan" fails and leaves a helper that holds its
// pipes, and "orphan-once" does so the first time only.
func standIn(kind string) {
	switch kind {
	case "exits":
		os.Exit(0)
	case "helper":
		time.Sleep(20 * time.Second)
		os.Exit(0)
	case "parent":
		parent()
	case "keeper":
		keeper()
	case "holder":
		holder()
	case "holding-helper":
		holdFile()
	}
	file, err := os.OpenFile(os.Getenv(standInStarts), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		os.Exit(1)
	}
	_, _ = file.WriteString(".")
	_ = file.Close()
	switch {
	case kind == "holds":
		startHoldingHelper()
	case kind == "hang-orphan":
		leaveHelper()
		time.Sleep(time.Minute)
		os.Exit(1)
	case kind == "hang":
		time.Sleep(time.Minute)
		os.Exit(1)
	case strings.HasPrefix(kind, "orphan") && (kind == "orphan" || starts(os.Getenv(standInStarts)) == 1):
		leaveHelper()
		fmt.Println("the stand-in gives up")
		os.Exit(7)
	case kind == "fail" || (kind == "once" && starts(os.Getenv(standInStarts)) == 1):
		fmt.Println("the stand-in gives up")
		os.Exit(7)
	}
	from, to := pipes()
	commands := bufio.NewReader(from)
	answers := to
	for {
		data, err := commands.ReadBytes(0)
		if err != nil {
			os.Exit(0)
		}
		var command struct {
			ID      int64  `json:"id"`
			Session string `json:"sessionId,omitempty"`
			Method  string `json:"method"`
		}
		if json.Unmarshal(data[:len(data)-1], &command) != nil {
			os.Exit(1)
		}
		result := map[string]any{}
		switch command.Method {
		case "Target.createTarget":
			result["targetId"] = "page"
		case "Target.attachToTarget":
			result["sessionId"] = "session"
		case "Runtime.evaluate":
			result["result"] = map[string]any{"type": "object", "className": "Window"}
		}
		answer, err := json.Marshal(map[string]any{"id": command.ID, "sessionId": command.Session, "result": result})
		if err != nil {
			os.Exit(1)
		}
		_, _ = answers.Write(append(answer, 0))
		if command.Method == "Browser.close" {
			os.Exit(0)
		}
		if command.Method == "Target.setDiscoverTargets" {
			// The first tab, which the client waits to hear of.
			_, _ = answers.WriteString(`{"method":"Target.targetCreated","params":{"targetInfo":{"targetId":"page","type":"page","title":"","url":"about:blank","attached":false,"canAccessOpener":false}}}` + "\x00")
		}
	}
}

// pipes are the ends that chromedp gave: named by a switch on Windows, and file
// descriptors elsewhere.
func pipes() (commands, answers *os.File) {
	in, out := uintptr(3), uintptr(4)
	if named, ok := strings.CutPrefix(os.Args[1], "--remote-debugging-io-pipes="); ok {
		if _, err := fmt.Sscanf(named, "%d,%d", &in, &out); err != nil {
			os.Exit(1)
		}
	}
	return os.NewFile(in, "commands"), os.NewFile(out, "answers")
}

// startHoldingHelper starts a process that holds a file in the profile, and
// returns once it does.
func startHoldingHelper() {
	helper := exec.Command(os.Args[0], "--holding-helper")
	helper.Env = append(os.Environ(), standInKind+"=holding-helper")
	for _, argument := range os.Args {
		if dir, ok := strings.CutPrefix(argument, "--user-data-dir="); ok {
			helper.Args = append(helper.Args, filepath.Join(dir, "held"))
		}
	}
	output, err := helper.StdoutPipe()
	if err != nil || helper.Start() != nil {
		os.Exit(1)
	}
	if _, err := bufio.NewReader(output).ReadString('\n'); err != nil {
		os.Exit(1)
	}
}

// holdFile keeps the file named on the command line open.
func holdFile() {
	file, err := os.Create(os.Args[2])
	if err != nil {
		os.Exit(1)
	}
	defer file.Close()
	fmt.Println("held")
	time.Sleep(20 * time.Second)
	os.Exit(0)
}

// leaveHelper starts a process that keeps the pipes of this one open.
func leaveHelper() {
	helper := exec.Command(os.Args[0], "--helper")
	helper.Env = append(os.Environ(), standInKind+"=helper")
	helper.Stdout = os.Stdout
	helper.ExtraFiles = []*os.File{os.NewFile(3, "commands"), os.NewFile(4, "answers")}
	if helper.Start() != nil {
		os.Exit(1)
	}
}

// parent starts a helper, says its process ID and stays.
func parent() {
	helper := exec.Command(os.Args[0], "--helper")
	helper.Env = append(os.Environ(), standInKind+"=helper")
	if helper.Start() != nil {
		os.Exit(1)
	}
	fmt.Println(helper.Process.Pid)
	time.Sleep(20 * time.Second)
	os.Exit(0)
}

// keeper holds a parent as the host holds Chrome, until it is killed.
func keeper() {
	held := exec.Command(os.Args[0], "--parent")
	held.Env = append(os.Environ(), standInKind+"=parent")
	held.Stdout = os.Stdout
	endWithParent(held)
	if held.Start() != nil {
		os.Exit(1)
	}
	contain(held.Process)
	time.Sleep(20 * time.Second)
	os.Exit(0)
}

// holder keeps a real Chrome up until it is killed.
func holder() {
	if _, err := New(Config{}).Describe(context.Background()); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
	fmt.Println("holding")
	time.Sleep(time.Minute)
	os.Exit(1)
}

// A killed program closes nothing, and may leave no Chrome either.
func TestNoChromeStaysWhenTheProgramIsKilled(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)
	cmd := exec.Command(os.Args[0], "--holder")
	cmd.Env = append(os.Environ(), standInKind+"=holder")
	output, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }()
	if line, err := bufio.NewReader(output).ReadString('\n'); strings.TrimSpace(line) != "holding" {
		t.Fatalf("the holder said %q: %v", line, err)
	}
	if n := len(started(t, before)); n < 2 {
		t.Fatalf("%d processes of Chrome, want it and what it started", n)
	}
	if err := cmd.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	expectNoneLeft(t, before)
}

func starts(file string) int {
	data, _ := os.ReadFile(file) // no file, no starts
	return len(data)
}

// withStandIn makes the stand-in the user's Chrome and returns a host and the
// count of its starts.
func withStandIn(t *testing.T, kind string) (*Host, func() int) {
	t.Helper()
	program, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "starts")
	t.Setenv("PORTRAITATOR_CHROME", program)
	t.Setenv(standInKind, kind)
	t.Setenv(standInStarts, file)
	return newHost(t), func() int { return starts(file) }
}

func TestChromeThatExitsIsStartedAgain(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in reads the pipe by its file descriptors")
	}
	host, started := withStandIn(t, "once")
	if err := host.startBrowser(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := started(); n != 2 {
		t.Errorf("started %d times, want 2", n)
	}
}

func TestChromeThatAlwaysExitsIsReported(t *testing.T) {
	host, started := withStandIn(t, "fail")
	err := host.startBrowser(t.Context())
	if !errors.Is(err, ErrChromeStart) || errors.Is(err, ErrNoChrome) {
		t.Fatalf("error = %v, want %v", err, ErrChromeStart)
	}
	program, _ := os.Executable()
	for _, want := range []string{program, "exit status 7", "the stand-in gives up"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error = %v, without %q", err, want)
		}
	}
	if strings.Contains(err.Error(), "install") {
		t.Errorf("error = %v, asks to install Chrome", err)
	}
	if n := started(); n != startAttempts {
		t.Errorf("started %d times, want %d", n, startAttempts)
	}
}

// A helper that lives on holds the pipe open, so only the process tells that it
// is gone.
func TestChromeThatExitsAndLeavesItsPipeOpenIsStartedAgain(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in hands on the pipe by its file descriptors")
	}
	for kind, want := range map[string]int{"orphan-once": 2, "orphan": startAttempts} {
		host, started := withStandIn(t, kind)
		host.startTimeout = 15 * time.Second
		begun := time.Now()
		err := host.startBrowser(t.Context())
		if took := time.Since(begun); took > 12*time.Second {
			t.Errorf("%s: took %v, so the exit was waited out", kind, took)
		}
		if n := started(); n != want {
			t.Errorf("%s: started %d times, want %d", kind, n, want)
		}
		if kind == "orphan-once" {
			if err != nil {
				t.Errorf("%s: %v", kind, err)
			}
			continue
		}
		if !errors.Is(err, ErrChromeStart) || !strings.Contains(err.Error(), "exit status 7") || !strings.Contains(err.Error(), "the stand-in gives up") {
			t.Errorf("%s: error = %v", kind, err)
		}
	}
}

func TestChromeThatDoesNotAnswerIsStartedOnce(t *testing.T) {
	host, started := withStandIn(t, "hang")
	host.startTimeout = time.Second
	err := host.startBrowser(t.Context())
	if !errors.Is(err, ErrChromeStart) || !errors.Is(err, chromedp.ErrStartTimeout) || started() != 1 {
		t.Errorf("error = %v after %d starts, want a timeout after one", err, started())
	}
}

// The kill at the limit leaves the pipes to a helper, and is no exit of Chrome's own.
func TestChromeThatDoesNotAnswerAndLeavesItsPipeOpenIsStartedOnce(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in hands on the pipe by its file descriptors")
	}
	host, started := withStandIn(t, "hang-orphan")
	host.startTimeout = 2 * time.Second
	begun := time.Now()
	err := host.startBrowser(t.Context())
	if took := time.Since(begun); took > 5*time.Second {
		t.Errorf("took %v", took)
	}
	if !errors.Is(err, ErrChromeStart) || !errors.Is(err, chromedp.ErrStartTimeout) || started() != 1 {
		t.Errorf("error = %v after %d starts, want a timeout after one", err, started())
	}
}

// The system says of a missing interpreter what it says of a missing program.
func TestChromeThatCannotBeRunIsThere(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows has no interpreter lines")
	}
	program := filepath.Join(t.TempDir(), "chrome")
	if err := os.WriteFile(program, []byte("#!/no/such/interpreter\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PORTRAITATOR_CHROME", program)
	err := newHost(t).startBrowser(t.Context())
	if !errors.Is(err, ErrChromeStart) || errors.Is(err, ErrNoChrome) || !strings.Contains(err.Error(), program) {
		t.Fatalf("error = %v, want %v", err, ErrChromeStart)
	}
}

func TestChromeThatIsAbsentIsAskedFor(t *testing.T) {
	t.Setenv("PORTRAITATOR_CHROME", filepath.Join(t.TempDir(), "no-chrome"))
	err := newHost(t).startBrowser(t.Context())
	if !errors.Is(err, ErrNoChrome) || errors.Is(err, ErrChromeStart) {
		t.Fatalf("error = %v, want %v", err, ErrNoChrome)
	}
}

func TestStartingChromeEndsWithItsContext(t *testing.T) {
	host, started := withStandIn(t, "fail")
	canceled, cancel := context.WithCancel(t.Context())
	cancel()
	if err := host.startBrowser(canceled); !errors.Is(err, context.Canceled) || started() != 0 {
		t.Errorf("error = %v after %d starts, want %v and none", err, started(), context.Canceled)
	}

	host, started = withStandIn(t, "hang")
	waiting, cancel := context.WithCancel(t.Context())
	defer cancel()
	go func() {
		for started() == 0 && waiting.Err() == nil {
			time.Sleep(10 * time.Millisecond)
		}
		cancel()
	}()
	if err := host.startBrowser(waiting); !errors.Is(err, context.Canceled) || started() != 1 {
		t.Errorf("error = %v after %d starts, want %v and one", err, started(), context.Canceled)
	}
}
