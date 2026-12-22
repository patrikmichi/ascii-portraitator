package fal

import (
	"net/netip"
	"testing"
	"time"
)

func TestQueueIsFalOverHTTPS(t *testing.T) {
	c := New(nil)
	if c.timeout != 2*time.Minute {
		t.Errorf("timeout = %v", c.timeout)
	}
	if got := c.base.String(); got != "https://queue.fal.run/" {
		t.Errorf("queue = %q", got)
	}
	for _, address := range []string{
		"http://queue.fal.run/a", "https://fal.run/a", "https://queue.fal.run.evil.example/a",
		"https://queue.fal.run:8443/a", "https://key@queue.fal.run/a", "https:queue.fal.run/a",
	} {
		if c.onQueue(address) {
			t.Errorf("the key would go to %s", address)
		}
	}
	if !c.onQueue("https://queue.fal.run/fal-ai/birefnet/requests/1/status") {
		t.Error("the queue's own address is refused")
	}
}

func TestPublicAddresses(t *testing.T) {
	for address, want := range map[string]bool{
		"8.8.8.8": true, "2606:4700:4700::1111": true, "64:ff9b::808:808": true,
		"127.0.0.1": false, "0.0.0.0": false, "0.1.2.3": false, "10.1.2.3": false, "172.16.0.1": false,
		"192.168.1.1": false, "169.254.169.254": false, "100.100.100.200": false, "198.18.0.1": false,
		"224.0.0.1": false, "255.255.255.255": false, "::1": false, "::": false, "fe80::1": false,
		"fe80::1%eth0": false, "fd00:ec2::254": false, "ff02::1": false, "::ffff:127.0.0.1": false,
		"::ffff:10.0.0.1": false, "::127.0.0.1": false, "64:ff9b::a00:1": false, "64:ff9b::7f00:1": false,
		"2002:7f00:1::": false, "2002:7f00:1::%eth0": false, "64:ff9b::a00:1%eth0": false,
		"2001:db8::1%1": false, "2606:4700:4700::1111%eth0": false, "2001::1": false, "fec0::1": false,
	} {
		if got := public(netip.MustParseAddr(address)); got != want {
			t.Errorf("public(%s) = %v", address, got)
		}
	}
}
