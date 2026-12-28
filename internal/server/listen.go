package server

import (
	"errors"
	"net"
	"slices"
)

// The ports above 1023 that browsers refuse to connect to, whoever listens on
// them. A system can hand any of them out as a free port.
var refusedPorts = []int{
	1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566,
	6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
}

// ListenFree listens on a free loopback port that a browser can connect to.
func ListenFree() (net.Listener, error) {
	return listenFree(func() (net.Listener, error) { return net.Listen("tcp4", "127.0.0.1:0") })
}

func listenFree(listen func() (net.Listener, error)) (net.Listener, error) {
	// A refused port stays taken until another is found, so that it is not handed out again.
	var refused []net.Listener
	defer func() {
		for _, listener := range refused {
			_ = listener.Close()
		}
	}()
	for len(refused) <= len(refusedPorts) {
		listener, err := listen()
		if err != nil {
			return nil, err
		}
		if !slices.Contains(refusedPorts, listener.Addr().(*net.TCPAddr).Port) {
			return listener, nil
		}
		refused = append(refused, listener)
	}
	return nil, errors.New("every free port is one that browsers refuse")
}
