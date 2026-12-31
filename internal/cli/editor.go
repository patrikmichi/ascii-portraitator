package cli

import (
	"fmt"
	"html"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"

	"github.com/spf13/cobra"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/generations"
	"github.com/patrikmichi/ascii-portraitator/internal/models"
	"github.com/patrikmichi/ascii-portraitator/internal/server"
	"github.com/patrikmichi/ascii-portraitator/internal/webui"
)

func newEditor() *cobra.Command {
	var port int
	var noBrowser bool
	cmd := &cobra.Command{
		Use:   "portraitator",
		Short: "Turn photos into ASCII and other portraits; alone, it opens the editor",
		Args: func(_ *cobra.Command, args []string) error {
			if len(args) > 0 {
				return usagef("unknown command %q", args[0])
			}
			return nil
		},
		RunE: func(cmd *cobra.Command, _ []string) error {
			folder, err := modelFolder()
			if err != nil {
				return err
			}
			stderr := cmd.ErrOrStderr()
			log := slog.New(slog.NewTextHandler(stderr, &slog.HandlerOptions{Level: slog.LevelWarn}))
			client := fal.New(falKey)
			results, err := openResults(client, log)
			if err != nil {
				// The editor works without image generation.
				fmt.Fprintln(stderr, "Image generation is off:", err)
			}
			app, err := server.Listen(server.Config{
				Files:       webui.Files(),
				Models:      folder,
				Fal:         client,
				Generations: results,
				Port:        port,
				Log:         log,
			})
			if err != nil {
				return err
			}
			if app.DefaultPortTaken() {
				fmt.Fprintf(stderr, "Port %d is taken, so presets and models stored in the browser do not show here.\n", server.DefaultPort)
			}
			fmt.Fprintf(cmd.OutOrStdout(), "ASCII Portraitator runs at %s until you press Ctrl+C.\n", app.URL())
			if !noBrowser {
				remove, err := openBrowser(app.LaunchURL())
				defer remove()
				if err != nil {
					fmt.Fprintln(stderr, "cannot open a browser:", err)
				}
			}
			// A tab needs such a link to reach the model folder and fal.ai.
			fmt.Fprintf(cmd.OutOrStdout(), "If no tab opened, open this link within a minute: %s\n", app.LaunchURL())
			return app.Serve(cmd.Context())
		},
	}
	cmd.Flags().IntVar(&port, "port", 0, fmt.Sprintf("port on this computer (default %d, or a free one when that is taken)", server.DefaultPort))
	cmd.Flags().BoolVar(&noBrowser, "no-browser", false, "do not open a browser tab")
	return cmd
}

// openResults opens the folder of generated pictures, next to the model folder.
func openResults(client *fal.Client, log *slog.Logger) (*generations.Store, error) {
	dir, err := models.DefaultDir()
	if err != nil {
		return nil, err
	}
	return generations.Open(filepath.Join(filepath.Dir(dir), "generations"), client, log)
}

// openerCommand opens a file with the program the system uses for it.
func openerCommand(path string) *exec.Cmd {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", path)
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", path)
	}
	return exec.Command("xdg-open", path)
}

// launchFile writes a page that leads to link. A link given to the browser as an
// argument would show in the list of processes, to every user of the computer;
// the file only this user can read.
func launchFile(link string) (path string, remove func(), err error) {
	dir, err := os.MkdirTemp("", "portraitator-")
	if err != nil {
		return "", func() {}, err
	}
	remove = func() { _ = os.RemoveAll(dir) }
	path = filepath.Join(dir, "open.html")
	page := `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=` + html.EscapeString(link) + `">`
	return path, remove, os.WriteFile(path, []byte(page), 0o600)
}

// openBrowser opens link and returns what removes the file it went through.
func openBrowser(link string) (remove func(), err error) {
	path, remove, err := launchFile(link)
	if err != nil {
		return remove, err
	}
	opener := openerCommand(path)
	// The browser has no use for the key.
	opener.Env = append(os.Environ(), "FAL_KEY=")
	if err := opener.Start(); err != nil {
		return remove, err
	}
	go func() { _ = opener.Wait() }()
	return remove, nil
}
