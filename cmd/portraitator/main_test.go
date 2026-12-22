package main

import (
	"errors"
	"fmt"
	"testing"

	"github.com/patrikmichi/ascii-portraitator/internal/renderhost"
)

func TestExitCode(t *testing.T) {
	for _, test := range []struct {
		err  error
		want int
	}{
		{renderhost.ErrNoChrome, 3},
		{fmt.Errorf("render: %w", renderhost.ErrNoWebGL), 3},
		{errors.New("the photo cannot be decoded"), 1},
	} {
		if got := exitCode(test.err); got != test.want {
			t.Errorf("exitCode(%v) = %d, want %d", test.err, got, test.want)
		}
	}
}
