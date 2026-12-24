// Command portraitator serves the portrait editor and draws portraits from the
// command line and for assistants, with an installed Chrome.
package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"

	"github.com/patrikmichi/ascii-portraitator/internal/cli"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	code := cli.Run(ctx, os.Args[1:], os.Stdin, os.Stdout, os.Stderr)
	stop()
	os.Exit(code)
}
