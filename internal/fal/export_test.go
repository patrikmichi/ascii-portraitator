package fal

import (
	"crypto/tls"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync/atomic"
	"time"
)

// EstimatePath is where a fake answers price estimates.
const EstimatePath = "/v1/models/pricing/estimate"

// Intercept answers in place of fal.ai for all requests that c makes with its key.
func Intercept(c *Client, answer func(*http.Request) (*http.Response, error)) {
	c.queue.Transport = roundTrip(answer)
}

// WithoutHistory makes c ask fal.ai to keep no history of its requests.
func WithoutHistory(c *Client) { c.noHistory = true }

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// KeepHistory lets fal.ai keep the history of this job.
func KeepHistory(job *Job) { job.noHistory = false }

// MissingResult records whether the queue answered c that a result it asked for
// is not there.
func MissingResult(c *Client) *atomic.Bool {
	missing := &atomic.Bool{}
	next := c.queue.Transport
	c.queue.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
		response, err := next.RoundTrip(r)
		asked := r.Method == http.MethodGet && !strings.HasSuffix(r.URL.Path, "/status")
		if asked && err == nil && response.StatusCode == http.StatusNotFound {
			missing.Store(true)
		}
		return response, err
	})
	return missing
}

// PointAt makes c use a fake fal.ai at base, the one loopback address that its
// results may then be downloaded from.
func PointAt(c *Client, base string, config *tls.Config, timeout time.Duration) {
	u, err := url.Parse(base + "/")
	if err != nil {
		panic(err)
	}
	fake := netip.MustParseAddrPort(u.Host)
	c.base, c.timeout, c.imageTimeout, c.poll = u, timeout, timeout, time.Millisecond
	c.estimate = base + EstimatePath
	c.allowed = func(address netip.AddrPort) bool { return address == fake || public(address.Addr()) }
	c.connect(config)
}
