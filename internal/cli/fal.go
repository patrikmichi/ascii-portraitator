package cli

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/spf13/cobra"
	"github.com/zalando/go-keyring"
	"golang.org/x/term"
)

func newFal() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "fal",
		Short: "Store or remove the fal.ai key",
		Args: func(_ *cobra.Command, args []string) error {
			return usagef("usage: portraitator fal login or portraitator fal logout")
		},
		RunE: func(*cobra.Command, []string) error { return nil },
	}
	login := &cobra.Command{
		Use:   "login",
		Short: "Read a fal.ai key from standard input into the system keychain",
		Args:  exactly(0),
		RunE: func(cmd *cobra.Command, _ []string) error {
			key, err := readSecret(cmd.Context(), cmd.InOrStdin(), cmd.ErrOrStderr())
			if err != nil {
				return err
			}
			if key == "" {
				return errors.New("no key was given")
			}
			if err := keyring.Set(keyService, keyUser, key); err != nil {
				// What the keychain says could repeat what it was given.
				return fmt.Errorf("cannot store the key in the system keychain, set FAL_KEY instead: %s",
					strings.ReplaceAll(err.Error(), key, "[key]"))
			}
			fmt.Fprintln(cmd.OutOrStdout(), "The key is stored in the system keychain.")
			return nil
		},
	}
	logout := &cobra.Command{
		Use:   "logout",
		Short: "Remove the fal.ai key from the system keychain",
		Args:  exactly(0),
		RunE: func(cmd *cobra.Command, _ []string) error {
			err := keyring.Delete(keyService, keyUser)
			switch {
			case errors.Is(err, keyring.ErrNotFound):
				fmt.Fprintln(cmd.OutOrStdout(), "There is no key in the system keychain.")
			case err != nil:
				return fmt.Errorf("cannot remove the key from the system keychain: %w", err)
			default:
				fmt.Fprintln(cmd.OutOrStdout(), "The key is removed from the system keychain.")
			}
			if os.Getenv("FAL_KEY") != "" {
				fmt.Fprintln(cmd.OutOrStdout(), "FAL_KEY is still set, and is used.")
			}
			return nil
		},
	}
	cmd.AddCommand(login, logout)
	return cmd
}

// readSecret reads one line, which a terminal does not show while it is typed.
func readSecret(ctx context.Context, in io.Reader, prompt io.Writer) (string, error) {
	file, ok := in.(*os.File)
	if !ok || !term.IsTerminal(int(file.Fd())) {
		line, err := bufio.NewReader(in).ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return "", err
		}
		return strings.TrimSpace(line), nil
	}
	fd := int(file.Fd())
	state, err := term.GetState(fd)
	if err != nil {
		return "", err
	}
	fmt.Fprint(prompt, "fal.ai key: ")
	defer fmt.Fprintln(prompt)
	type answer struct {
		key []byte
		err error
	}
	read := make(chan answer, 1)
	go func() {
		key, err := term.ReadPassword(fd)
		read <- answer{key, err}
	}()
	select {
	case answered := <-read:
		return strings.TrimSpace(string(answered.key)), answered.err
	case <-ctx.Done():
		// The read cannot be stopped, so what it turned off is turned on here.
		_ = term.Restore(fd, state)
		return "", ctx.Err()
	}
}
