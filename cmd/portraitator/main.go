// Command portraitator renders portraits with an installed Chrome.
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/signal"

	"github.com/patrikmichi/ascii-portraitator/internal/renderhost"
)

const usage = "usage: portraitator test-pattern <photo> <out.png>"

func main() {
	if len(os.Args) != 4 || os.Args[1] != "test-pattern" {
		fmt.Fprintln(os.Stderr, usage)
		os.Exit(2)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	err := testPattern(ctx, os.Args[2], os.Args[3])
	stop()
	if err != nil {
		fmt.Fprintln(os.Stderr, "portraitator:", err)
		os.Exit(exitCode(err))
	}
}

// exitCode is 3 when Chrome has to be installed or repaired.
func exitCode(err error) int {
	if errors.Is(err, renderhost.ErrNoChrome) || errors.Is(err, renderhost.ErrNoWebGL) {
		return 3
	}
	return 1
}

func testPattern(ctx context.Context, photoPath, outPath string) error {
	photo, err := os.Open(photoPath)
	if err != nil {
		return err
	}
	defer photo.Close()

	result, err := renderhost.Render(ctx, photo, 4096)
	if err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "drawn in %v by %s\n", result.Duration, result.Renderer)
	return os.WriteFile(outPath, result.PNG, 0o644)
}
