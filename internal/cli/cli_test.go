package cli

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/spf13/cobra"
	"github.com/zalando/go-keyring"

	"github.com/patrikmichi/ascii-portraitator/internal/renderhost"
)

// No test reaches the keychain of the machine.
func TestMain(m *testing.M) {
	keyring.MockInit()
	os.Exit(m.Run())
}

func run(t *testing.T, stdin string, args ...string) (code int, output string) {
	t.Helper()
	var stdout, stderr bytes.Buffer
	code = Run(t.Context(), args, strings.NewReader(stdin), &stdout, &stderr)
	return code, stdout.String() + stderr.String()
}

func TestFalLoginAndLogout(t *testing.T) {
	keyring.MockInit()
	t.Setenv("FAL_KEY", "")
	const secret = "id-1234:very-secret"

	code, output := run(t, secret+"\n", "fal", "login")
	if code != 0 || strings.Contains(output, secret) {
		t.Fatalf("login: %d %q", code, output)
	}
	if key, err := falKey(); err != nil || key != secret {
		t.Errorf("key = %q, %v", key, err)
	}
	t.Setenv("FAL_KEY", "from-the-environment")
	if key, _ := falKey(); key != "from-the-environment" {
		t.Errorf("with FAL_KEY set, key = %q", key)
	}
	t.Setenv("FAL_KEY", "")
	if code, output := run(t, "", "fal", "logout"); code != 0 || strings.Contains(output, secret) {
		t.Fatalf("logout: %d %q", code, output)
	}
	if key, err := falKey(); err != nil || key != "" {
		t.Errorf("after logout, key = %q, %v", key, err)
	}
	if code, output := run(t, "", "fal", "logout"); code != 0 || !strings.Contains(output, "no key") {
		t.Errorf("second logout: %d %q", code, output)
	}
	if code, output := run(t, "\n", "fal", "login"); code != 1 {
		t.Errorf("an empty key: %d %q", code, output)
	}
}

func TestKeychainFailureHidesTheKey(t *testing.T) {
	keyring.MockInitWithError(errors.New("refused: very-secret"))
	t.Cleanup(keyring.MockInit)
	code, output := run(t, "very-secret\n", "fal", "login")
	if code != 1 || strings.Contains(output, "very-secret") || !strings.Contains(output, "FAL_KEY") {
		t.Errorf("%d %q", code, output)
	}
}

// isolate moves the user's data directory, where the model folder is.
func isolate(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	switch runtime.GOOS {
	case "windows":
		t.Setenv("LocalAppData", dir)
	case "darwin":
		t.Setenv("HOME", dir)
	default:
		t.Setenv("XDG_DATA_HOME", dir)
	}
}

func TestModels(t *testing.T) {
	isolate(t)
	file := filepath.Join(t.TempDir(), "My model (v2).onnx")
	if err := os.WriteFile(file, []byte("onnx"), 0o600); err != nil {
		t.Fatal(err)
	}
	if code, output := run(t, "", "models", "list"); code != 0 || output != "" {
		t.Fatalf("empty list: %d %q", code, output)
	}
	if code, output := run(t, "", "models", "add", file, "--input-size", "320", "--output", "logits", "--mean", "0.1,0.2,0.3"); code != 0 {
		t.Fatalf("add: %d %q", code, output)
	}
	code, output := run(t, "", "models", "list")
	if code != 0 || !strings.Contains(output, "My-model-v2") || !strings.Contains(output, "320") || !strings.Contains(output, "logits") {
		t.Errorf("list: %d %q", code, output)
	}
	if code, output := run(t, "", "models", "add", file, "--input-size", "320"); code != 1 {
		t.Errorf("a second model of the name: %d %q", code, output)
	}
	if code, output := run(t, "", "models", "remove", "My-model-v2"); code != 0 {
		t.Errorf("remove: %d %q", code, output)
	}
	if code, output := run(t, "", "models", "remove", "My-model-v2"); code != 1 {
		t.Errorf("second remove: %d %q", code, output)
	}
}

func TestUsageErrors(t *testing.T) {
	photo := filepath.Join(t.TempDir(), "photo.png")
	if err := os.WriteFile(photo, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, args := range [][]string{
		{"paint"},
		{"render"},
		{"render", photo, "--nonsense"},
		{"render", photo, "--size", "100"},
		{"render", photo, "--size", "200", "--columns", "201"},
		{"render", photo, "--grid", "--size", "900"},
		{"render", photo, "--grid", "--style", "ascii"},
		{"render", photo, "--grid-styles", "a,b,c,d,e,f"},
		{"render", photo, "--set", "brightness=1"},
		{"render", photo, "--rotate", "45"},
		{"grid", photo, "--straighten", "60"},
		{"render", photo, "--look", "a-classic", "--recipe", "a-classic"},
		{"grid", photo, "--styles", "ascii,ascii,ascii,ascii,ascii,ascii"},
		{"models"},
		{"models", "add", photo, "--input-size", "8", "--mean", "1"},
		{"fal"},
		{"mcp"},
		{"mcp", "--workspace", photo},
		{"models", "add", photo},
		{"help", "nonsense"},
	} {
		if code, output := run(t, "", args...); code != 2 {
			t.Errorf("%q: %d %q", args, code, output)
		}
	}
	if code, output := run(t, "", "render", filepath.Join(t.TempDir(), "missing.png")); code != 1 {
		t.Errorf("a missing photo: %d %q", code, output)
	}
}

func TestExitCode(t *testing.T) {
	for _, test := range []struct {
		err  error
		want int
	}{
		{renderhost.ErrNoChrome, 3},
		{fmt.Errorf("render: %w", renderhost.ErrNoWebGL), 3},
		{usagef("what"), 2},
		{errors.New("the photo cannot be decoded"), 1},
	} {
		if got := exitCode(test.err); got != test.want {
			t.Errorf("exitCode(%v) = %d, want %d", test.err, got, test.want)
		}
	}
}

// Every user of a computer can read the arguments of its processes.
func TestLaunchLinkIsNotAnArgument(t *testing.T) {
	const link = "http://127.0.0.1:47291/?code=SECRET&x=1"
	path, remove, err := launchFile(link)
	if err != nil {
		t.Fatal(err)
	}
	defer remove()
	if args := openerCommand(path).Args; !slices.Contains(args, path) || strings.Contains(strings.Join(args, " "), "SECRET") {
		t.Errorf("arguments: %q", args)
	}
	page, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(page), "url=http://127.0.0.1:47291/?code=SECRET&amp;x=1") {
		t.Errorf("page: %q", page)
	}
	if info, err := os.Stat(path); err != nil {
		t.Fatal(err)
	} else if runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Errorf("mode %v", info.Mode())
	}
	remove()
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("the file stayed: %v", err)
	}
}

func TestTurnAndPictureFlags(t *testing.T) {
	dir := t.TempDir()
	photo, picture := filepath.Join(dir, "photo.png"), filepath.Join(dir, "behind.png")
	for _, path := range []string{photo, picture} {
		if err := os.WriteFile(path, []byte(filepath.Base(path)), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	var d drawing
	cmd := &cobra.Command{}
	d.flags(cmd.Flags())
	if err := cmd.Flags().Parse([]string{"--rotate", "90", "--flip-x", "--flip-y", "--straighten", "-7.5", "--picture", picture, "--image", "sand=" + picture}); err != nil {
		t.Fatal(err)
	}
	job, err := d.job(cmd, photo)
	if err != nil {
		t.Fatal(err)
	}
	if want := (renderhost.Turn{Rotate: 90, FlipX: true, FlipY: true, Straighten: -7.5}); job.Turn != want {
		t.Errorf("turn %+v, want %+v", job.Turn, want)
	}
	if string(job.Picture) != "behind.png" {
		t.Errorf("picture %q", job.Picture)
	}
	if string(job.Images["sand"]) != "behind.png" {
		t.Errorf("images %q", job.Images)
	}
}
