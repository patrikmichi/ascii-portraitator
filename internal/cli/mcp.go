package cli

import (
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/spf13/cobra"

	"github.com/patrikmichi/ascii-portraitator/internal/mcpserver"
)

func newMCP() *cobra.Command {
	var workspace string
	cmd := &cobra.Command{
		Use:   "mcp --workspace <dir>",
		Short: "Offer the renderer to an assistant over the Model Context Protocol on standard input and output",
		Args:  exactly(0),
		RunE: func(cmd *cobra.Command, _ []string) error {
			if rest, found := strings.CutPrefix(workspace, "~"); found && (rest == "" || os.IsPathSeparator(rest[0])) {
				home, err := os.UserHomeDir()
				if err != nil {
					return err
				}
				workspace = filepath.Join(home, rest)
			}
			if info, err := os.Stat(workspace); workspace == "" || err != nil || !info.IsDir() {
				return usagef("--workspace must be an existing directory")
			}
			host, err := newHost()
			if err != nil {
				return err
			}
			server, err := mcpserver.New(workspace, host)
			if err != nil {
				return errors.Join(err, host.Close())
			}
			return errors.Join(server.Run(cmd.Context()), host.Close())
		},
	}
	cmd.Flags().StringVar(&workspace, "workspace", "", "folder with the photos, which also receives the results")
	return cmd
}
