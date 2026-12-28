package server

import (
	"net"
	"testing"
)

// ported is a listener that says it listens on a port.
type ported struct {
	net.Listener
	port   int
	closed bool
}

func (p *ported) Addr() net.Addr { return &net.TCPAddr{Port: p.port} }
func (p *ported) Close() error   { p.closed = true; return nil }

func TestListenFreePassesOverPortsBrowsersRefuse(t *testing.T) {
	handedOut := []*ported{{port: 6000}, {port: 10080}, {port: 50000}}
	next := 0
	listener, err := listenFree(func() (net.Listener, error) {
		next++
		return handedOut[next-1], nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if port := listener.Addr().(*net.TCPAddr).Port; port != 50000 {
		t.Errorf("port = %d, want 50000", port)
	}
	for _, each := range handedOut {
		if each.closed != (each.port != 50000) {
			t.Errorf("port %d closed = %v", each.port, each.closed)
		}
	}
}

func TestListenFreeGivesUp(t *testing.T) {
	calls := 0
	_, err := listenFree(func() (net.Listener, error) {
		calls++
		return &ported{port: 6000}, nil
	})
	if err == nil || calls > 100 {
		t.Errorf("error = %v after %d ports", err, calls)
	}
}
