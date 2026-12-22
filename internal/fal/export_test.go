package fal

import (
	"crypto/tls"
	"net/netip"
	"net/url"
	"time"
)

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
