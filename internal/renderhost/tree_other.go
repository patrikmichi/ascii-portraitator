//go:build !windows

package renderhost

import "os"

// contain has nothing to do: where the system allows it, chromedp ends the
// processes that name the profile of a Chrome that exited.
func contain(*os.Process) (end func()) { return func() {} }
