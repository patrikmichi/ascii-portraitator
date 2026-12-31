package fal

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"syscall"
)

const (
	maxResultBytes = 32 << 20
	maxRedirects   = 5
)

var (
	errPrivateAddress = errors.New("the address is not public")
	errRedirect       = errors.New("redirect refused")
)

func tooLarge() *Error {
	return fail(http.StatusBadGateway, "The result from fal.ai is larger than %d MB.", maxResultBytes>>20)
}

// Ranges that are not marked private by netip but do not lead to the public internet.
var reserved = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"), // carrier-grade NAT
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("::/96"),
	netip.MustParsePrefix("64:ff9b:1::/48"),
	netip.MustParsePrefix("100::/64"),
	netip.MustParsePrefix("2001::/32"), // Teredo
	netip.MustParsePrefix("2001:db8::/32"),
	netip.MustParsePrefix("2002::/16"), // 6to4
	netip.MustParsePrefix("fec0::/10"),
}

// Addresses in this range stand for an IPv4 address on networks without IPv4.
var translated = netip.MustParsePrefix("64:ff9b::/96")

func public(address netip.Addr) bool {
	// A zone names a link of this machine, and keeps a prefix from matching.
	if address.Zone() != "" {
		return false
	}
	address = address.Unmap()
	if translated.Contains(address) {
		bytes := address.As16()
		address = netip.AddrFrom4([4]byte(bytes[12:]))
	}
	// Global unicast leaves out loopback, link-local, multicast and unspecified.
	if !address.IsGlobalUnicast() || address.IsPrivate() {
		return false
	}
	for _, prefix := range reserved {
		if prefix.Contains(address) {
			return false
		}
	}
	return true
}

// downloadClient connects only to allowed addresses. The check runs on the
// resolved address of every connection, so neither a DNS answer nor a redirect
// gets past it.
func (c *Client) downloadClient(config *tls.Config) *http.Client {
	dialer := &net.Dialer{Control: func(_, address string, _ syscall.RawConn) error {
		resolved, err := netip.ParseAddrPort(address)
		if err != nil || !c.allowed(resolved) {
			return errPrivateAddress
		}
		return nil
	}}
	return &http.Client{
		// A proxy would resolve names itself, past the check.
		Transport: &http.Transport{DialContext: dialer.DialContext, TLSClientConfig: config, ForceAttemptHTTP2: true},
		CheckRedirect: func(request *http.Request, previous []*http.Request) error {
			if request.URL.Scheme != "https" || len(previous) > maxRedirects {
				return errRedirect
			}
			// The client would copy the previous address into the header.
			request.Header.Del("Referer")
			return nil
		},
	}
}

// download returns the bytes of a result, which is a data URI or an https address.
// The request carries no key.
func (c *Client) download(ctx context.Context, address string) ([]byte, error) {
	if data, ok := strings.CutPrefix(address, "data:"); ok {
		return decodeDataURI(data)
	}
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "https" || u.User != nil {
		return nil, fail(http.StatusBadGateway, "The result from fal.ai has an address that is not https.")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, fail(http.StatusBadGateway, "The result from fal.ai has an unusable address.")
	}
	response, err := c.downloads.Do(request)
	if errors.Is(err, errPrivateAddress) {
		return nil, fail(http.StatusBadGateway, "The result address from fal.ai is not public, so it was not downloaded.")
	}
	if err != nil {
		failure := fail(http.StatusBadGateway, "The result from fal.ai cannot be downloaded.")
		failure.passing = !errors.Is(err, errRedirect)
		return nil, ended(ctx, failure)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		failure := fail(http.StatusBadGateway, "Downloading the result from fal.ai failed with status %d.", response.StatusCode)
		failure.passing = response.StatusCode == http.StatusTooManyRequests || response.StatusCode >= http.StatusInternalServerError
		return nil, failure
	}
	if response.ContentLength > maxResultBytes {
		return nil, tooLarge()
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxResultBytes+1))
	if err != nil {
		return nil, ended(ctx, temporary(fail(http.StatusBadGateway, "The result from fal.ai was cut off.")))
	}
	if len(data) > maxResultBytes {
		return nil, tooLarge()
	}
	return data, nil
}

func decodeDataURI(data string) ([]byte, error) {
	header, encoded, ok := strings.Cut(data, ",")
	if !ok || !strings.HasSuffix(header, ";base64") {
		return nil, fail(http.StatusBadGateway, "The result from fal.ai cannot be read.")
	}
	if base64.StdEncoding.DecodedLen(len(encoded)) > maxResultBytes+2 {
		return nil, tooLarge()
	}
	decoded, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, fail(http.StatusBadGateway, "The result from fal.ai cannot be read.")
	}
	if len(decoded) > maxResultBytes {
		return nil, tooLarge()
	}
	return decoded, nil
}
