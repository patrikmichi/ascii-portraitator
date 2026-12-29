// Package cli is the portraitator command line.
package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/spf13/cobra"
	"github.com/zalando/go-keyring"

	"github.com/patrikmichi/ascii-portraitator/internal/models"
	"github.com/patrikmichi/ascii-portraitator/internal/renderhost"
)

// The names under which the fal.ai key is kept in the system keychain.
const (
	keyService = "ascii-portraitator"
	keyUser    = "fal.ai"
)

// usageError is a command that was not written as it has to be.
type usageError struct{ error }

func usagef(format string, args ...any) error { return usageError{fmt.Errorf(format, args...)} }

// Run runs one command and returns the exit code: 0, 1 for a failure, 2 for a
// command that cannot be understood and 3 when Chrome has to be installed or
// repaired.
func Run(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	root := newRoot()
	root.SetArgs(args)
	root.SetIn(stdin)
	root.SetOut(stdout)
	root.SetErr(stderr)
	err := root.ExecuteContext(ctx)
	if err == nil {
		return 0
	}
	fmt.Fprintln(stderr, "portraitator:", err)
	return exitCode(err)
}

func exitCode(err error) int {
	var usage usageError
	var job *renderhost.InvalidJobError
	switch {
	case errors.Is(err, renderhost.ErrNoChrome), errors.Is(err, renderhost.ErrChromeStart), errors.Is(err, renderhost.ErrNoWebGL):
		return 3
	case errors.As(err, &usage), errors.As(err, &job):
		return 2
	}
	return 1
}

func newRoot() *cobra.Command {
	root := newEditor()
	root.SilenceUsage = true
	root.SilenceErrors = true
	root.CompletionOptions.DisableDefaultCmd = true
	root.SetFlagErrorFunc(func(_ *cobra.Command, err error) error { return usageError{err} })
	root.AddCommand(newRender(), newGrid(), newMCP(), newModels(), newFal())
	refuseUnknownHelp(root)
	return root
}

// refuseUnknownHelp makes help of a command that does not exist a usage error,
// which Cobra only prints.
func refuseUnknownHelp(root *cobra.Command) {
	root.InitDefaultHelpCmd()
	help, _, err := root.Find([]string{"help"})
	if err != nil {
		return // the default help command was just added
	}
	help.Args = func(_ *cobra.Command, args []string) error {
		if _, rest, err := root.Find(args); err != nil || len(rest) > 0 {
			return usagef("unknown command %q", strings.Join(args, " "))
		}
		return nil
	}
}

// exactly asks for this many arguments.
func exactly(count int) cobra.PositionalArgs {
	return func(cmd *cobra.Command, args []string) error {
		if len(args) != count {
			return usagef("usage: %s", cmd.UseLine())
		}
		return nil
	}
}

func modelFolder() (*models.Folder, error) {
	dir, err := models.DefaultDir()
	if err != nil {
		return nil, err
	}
	return models.New(dir), nil
}

// falKey returns the key from FAL_KEY, or else from the system keychain. It is
// empty when there is none.
func falKey() (string, error) {
	if key := os.Getenv("FAL_KEY"); key != "" {
		return key, nil
	}
	key, err := keyring.Get(keyService, keyUser)
	if errors.Is(err, keyring.ErrNotFound) {
		return "", nil
	}
	return key, err
}

func newHost() (*renderhost.Host, error) {
	folder, err := modelFolder()
	if err != nil {
		return nil, err
	}
	return renderhost.New(renderhost.Config{Models: folder, FalKey: falKey}), nil
}
