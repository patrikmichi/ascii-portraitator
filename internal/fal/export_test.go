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

// WithoutHistory makes c ask fal.ai to keep no history of its requests.
func WithoutHistory(c *Client) { c.noHistory = true }

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// FetchedResult records whether c got as far as asking the queue for a result.
func FetchedResult(c *Client) *atomic.Bool {
	fetched := &atomic.Bool{}
	next := c.queue.Transport
	c.queue.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.Method == http.MethodGet && !strings.HasSuffix(r.URL.Path, "/status") {
			fetched.Store(true)
		}
		return next.RoundTrip(r)
	})
	return fetched
}

// PointAt makes c use a fake fal.ai at base, the one loopback address that its
// results may then be downloaded from.
func PointAt(c *Client, base string, config *tls.Config, timeout time.Duration) {
	u, err := url.Parse(base + "/")
	if err != nil {
		panic(err)
	}
	fake := netip.MustParseAddrPort(u.Host)
	c.base, c.timeout, c.poll = u, timeout, time.Millisecond
	c.allowed = func(address netip.AddrPort) bool { return address == fake || public(address.Addr()) }
	c.connect(config)
}
