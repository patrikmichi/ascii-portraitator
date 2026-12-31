// Package fal cuts out subjects and makes pictures with models on fal.ai. The API
// key goes only to the fal.ai queue and its price estimate, and no error carries
// the key, a prompt, photo data or a response body.
package fal

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	queueURL = "https://queue.fal.run/"

	timeout = 120 * time.Second
	// Pictures take longer to make than to cut out.
	imageTimeout = 3 * time.Minute
	// Each of these is long enough for one small request to a working service.
	cancelTimeout = 10 * time.Second
	submitGrace   = 10 * time.Second

	maxStatusBytes = 1 << 20
	// A result can be a data URI, which base64 makes a third larger.
	maxResponseBytes = maxResultBytes/3*4 + maxStatusBytes

	// MaxJobs is how many masks are worked on at once. A job holds up to a few hundred MB while it decodes and scales its
	// images, so together with the limits on their size this bounds the memory.
	MaxJobs = 2

	// Result files are public by default and kept for good.
	lifecycle = `{"expiration_duration_seconds":3600}`
)

// Output is what an endpoint returns: the photo with a transparent background,
// or the mask itself.
type Output string

const (
	Cutout Output = "cutout"
	Mask   Output = "mask"
)

// Request is one photo to cut out.
type Request struct {
	// Image is a PNG or JPEG file.
	Image []byte
	// Endpoint is a fal.ai model ID such as fal-ai/birefnet/v2.
	Endpoint string
	// Output is needed for custom endpoints. For the listed ones it is known.
	Output Output
}

// Error is a failure described in plain text for the user.
type Error struct {
	// Status is the HTTP status that the local API answers with.
	Status  int
	Message string

	// passing marks a failure that asking again may get past.
	passing bool
}

func (e *Error) Error() string { return e.Message }

func fail(status int, format string, args ...any) *Error {
	return &Error{Status: status, Message: fmt.Sprintf(format, args...)}
}

type model struct {
	output Output
	// input holds the fields sent besides image_url.
	input map[string]any
}

// The endpoints whose inputs and outputs are known.
var listed = map[string]model{
	"fal-ai/birefnet/v2":            {output: Mask, input: map[string]any{"mask_only": true}},
	"fal-ai/bria/background/remove": {output: Cutout},
	"fal-ai/imageutils/rembg":       {output: Cutout},
}

// An owner and an app, then an optional path. No segment can start with a dot,
// and nothing that is special in a URL is allowed.
var endpointPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]*(/[A-Za-z0-9][A-Za-z0-9_.-]*){1,5}$`)

// ValidEndpoint reports whether id has the form of a fal.ai model ID.
func ValidEndpoint(id string) bool {
	return len(id) <= 200 && endpointPattern.MatchString(id)
}

// Client runs requests on the fal.ai queue. It is safe for concurrent use.
type Client struct {
	key func() (string, error)

	base      *url.URL
	queue     *http.Client
	downloads *http.Client
	// estimate is the address of the price estimate.
	estimate string
	// allowed decides which addresses results may be downloaded from.
	allowed      func(netip.AddrPort) bool
	timeout      time.Duration
	imageTimeout time.Duration
	poll         time.Duration
	// noHistory asks fal.ai not to keep the inputs and outputs of requests.
	noHistory bool

	// jobs has a place for each photo that may be decoded and worked on at once.
	jobs chan struct{}

	mu sync.Mutex
	// busy counts the calls of Mask and the cancellations still running.
	busy int
	// idle is closed when busy drops to zero, for those who wait for that.
	idle chan struct{}
}

func (c *Client) begin() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.busy++
}

func (c *Client) end() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.busy--
	if c.busy == 0 && c.idle != nil {
		close(c.idle)
		c.idle = nil
	}
}

// Wait blocks until no request is running and every cancellation at fal.ai has
// been sent, so that a program does not end with a job still running there.
func (c *Client) Wait(ctx context.Context) error {
	c.mu.Lock()
	if c.busy == 0 {
		c.mu.Unlock()
		return nil
	}
	if c.idle == nil {
		c.idle = make(chan struct{})
	}
	idle := c.idle
	c.mu.Unlock()
	select {
	case <-idle:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// New returns a client that asks key for the API key before every use, so that a
// key stored or removed later takes effect. An empty key means that there is none.
func New(key func() (string, error)) *Client {
	base, err := url.Parse(queueURL)
	if err != nil {
		panic(err) // the URL is a constant
	}
	c := &Client{key: key, base: base, estimate: estimateURL, timeout: timeout, imageTimeout: imageTimeout, poll: 500 * time.Millisecond, jobs: make(chan struct{}, MaxJobs)}
	c.allowed = func(address netip.AddrPort) bool { return public(address.Addr()) }
	c.connect(nil)
	return c
}

func (c *Client) connect(config *tls.Config) {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.TLSClientConfig = config
	c.queue = &http.Client{
		Transport: transport,
		// A redirect could take the key to another host.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	c.downloads = c.downloadClient(config)
}

// HasKey reports whether there is a key to use.
func (c *Client) HasKey() bool {
	_, err := c.apiKey()
	return err == nil
}

func (c *Client) apiKey() (string, error) {
	noKey := fail(http.StatusUnauthorized, "There is no fal.ai key. Add one with `portraitator fal login` or set FAL_KEY.")
	if c.key == nil {
		return "", noKey
	}
	key, err := c.key()
	if err != nil {
		return "", fail(http.StatusUnauthorized, "The fal.ai key cannot be read. Store it again with `portraitator fal login` or set FAL_KEY.")
	}
	if key = strings.TrimSpace(key); key == "" {
		return "", noKey
	}
	return key, nil
}

// Mask returns a grayscale PNG of the size of the photo, white where the subject
// is. It takes at most two minutes and cancels the request at fal.ai when it
// gives up, without making the caller wait for that: see Wait. It returns an
// *Error, or ctx.Err when the caller gave up.
func (c *Client) Mask(ctx context.Context, request Request) ([]byte, error) {
	c.begin()
	defer c.end()
	mask, err := c.mask(ctx, request)
	switch {
	case err == nil:
		return mask, nil
	case errors.Is(ctx.Err(), context.Canceled):
		return nil, ctx.Err()
	}
	var known *Error
	if errors.As(err, &known) {
		return nil, known
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return nil, fail(http.StatusGatewayTimeout, "fal.ai did not finish in %d seconds. Try again.", int(c.timeout.Seconds()))
	}
	return nil, fail(http.StatusBadGateway, "The request to fal.ai failed.")
}

func (c *Client) mask(ctx context.Context, request Request) ([]byte, error) {
	if !ValidEndpoint(request.Endpoint) {
		return nil, fail(http.StatusBadRequest, "The endpoint must be a fal.ai model ID such as owner/model.")
	}
	chosen, ok := listed[request.Endpoint]
	if !ok {
		if request.Output != Cutout && request.Output != Mask {
			return nil, fail(http.StatusBadRequest, "The output must be cutout or mask.")
		}
		chosen = model{output: request.Output}
	}
	key, err := c.apiKey()
	if err != nil {
		return nil, err
	}

	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()

	select {
	case c.jobs <- struct{}{}:
		defer func() { <-c.jobs }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	photo, err := prepare(request.Image)
	if err != nil {
		return nil, err
	}
	input := map[string]any{"image_url": photo.dataURI}
	for name, value := range chosen.input {
		input[name] = value
	}
	var response struct {
		Image struct {
			URL string `json:"url"`
		} `json:"image"`
	}
	err = c.run(ctx, key, job{endpoint: request.Endpoint, input: input, noHistory: c.noHistory}, &response)
	if err == nil && response.Image.URL == "" {
		err = fail(http.StatusBadGateway, "The fal.ai model returned no image.")
	}
	if err != nil {
		return nil, ended(ctx, err)
	}
	result, err := c.download(ctx, response.Image.URL)
	if err != nil {
		return nil, ended(ctx, err)
	}
	return grayMask(result, chosen.output, photo.width, photo.height)
}

// ended replaces the error of a request that failed because time ran out.
func ended(ctx context.Context, err error) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return err
}

// job is one request for the queue.
type job struct {
	endpoint string
	input    map[string]any
	// noHistory asks fal.ai not to keep the inputs and outputs.
	noHistory bool
	// stop is closed when the user cancels. Nil for requests without that.
	stop <-chan struct{}
	// retry repeats a status or result request that failed for a passing reason.
	retry bool
	// posted is set once the submission is on its way. Nil when nobody asks.
	posted *bool
}

// ErrStopped means that a request was canceled and gave no result.
var ErrStopped = errors.New("the request was canceled")

// ErrUnconfirmed is an ErrStopped that fal.ai did not confirm, so that it may
// have gone on with the request.
var ErrUnconfirmed = fmt.Errorf("%w without confirmation", ErrStopped)

func passing(err error) bool {
	var known *Error
	return errors.As(err, &known) && known.passing
}

// temporary marks e as passing.
func temporary(e *Error) *Error {
	e.passing = true
	return e
}

// insist repeats a GET while it fails for a passing reason, until ctx ends.
// When stop is closed during a wait it asks once more and then gives up.
func (c *Client) insist(ctx context.Context, stop <-chan struct{}, get func() error) error {
	wait, last := c.poll, false
	for {
		err := get()
		switch {
		case !passing(err):
			return err
		case last:
			return ErrUnconfirmed
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-stop:
			last = true
		case <-time.After(wait):
		}
		wait = min(wait*2, 16*c.poll)
	}
}

func stopped(stop <-chan struct{}) bool {
	select {
	case <-stop:
		return true
	default:
		return false
	}
}

// run submits a job, waits for it to finish and decodes its result into result.
// After job.stop it cancels the request at fal.ai and goes on waiting, because a
// request that fal.ai finishes anyway may be charged, so its result is kept.
func (c *Client) run(ctx context.Context, key string, job job, result any) error {
	body, err := json.Marshal(job.input)
	if err != nil {
		return err
	}

	var submitted struct {
		StatusURL   string `json:"status_url"`
		ResponseURL string `json:"response_url"`
		CancelURL   string `json:"cancel_url"`
	}
	// The grace period below is only for a submission already on its way: the
	// photo of a caller who has given up is not sent.
	if err := ctx.Err(); err != nil {
		return err
	}
	if stopped(job.stop) {
		return ErrStopped
	}
	if job.posted != nil {
		*job.posted = true
	}
	submitCtx, stop := outlive(ctx, submitGrace)
	err = c.call(submitCtx, key, http.MethodPost, c.base.JoinPath(job.endpoint).String(), body, maxStatusBytes, &submitted, job.noHistory)
	stop()
	var rejected *upstreamError
	if errors.As(err, &rejected) {
		rejected.submit = true
		if rejected.status == http.StatusNotFound {
			rejected.told = fail(http.StatusBadRequest, "fal.ai has no model with this endpoint ID.")
		}
	}
	if err != nil {
		return err
	}

	finished := false
	if c.onQueue(submitted.CancelURL) {
		defer func() {
			if !finished {
				c.begin()
				go func() {
					defer c.end()
					c.cancel(key, submitted.CancelURL)
				}()
			}
		}()
	}
	for _, address := range []string{submitted.StatusURL, submitted.ResponseURL, submitted.CancelURL} {
		if !c.onQueue(address) {
			return fail(http.StatusBadGateway, "fal.ai returned an address outside its queue, so the key was not sent there.")
		}
	}

	wait := c.poll
	// canceled means that fal.ai was asked to stop.
	canceled := false
	askToStop := func() {
		c.cancel(key, submitted.CancelURL)
		canceled, job.stop = true, nil
	}
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		if stopped(job.stop) {
			askToStop()
		}
		var state struct {
			Status    string `json:"status"`
			Error     any    `json:"error"`
			ErrorType any    `json:"error_type"`
		}
		err := c.call(ctx, key, http.MethodGet, submitted.StatusURL, nil, maxStatusBytes, &state, false)
		// A request taken out of the queue is no longer there.
		if canceled && errors.As(err, &rejected) && rejected.status == http.StatusNotFound {
			finished = true
			return ErrStopped
		}
		longest := 4 * c.poll
		switch {
		case job.retry && passing(err):
			longest = 16 * c.poll
		case err != nil:
			return err
		case state.Status == "COMPLETED":
			finished = true
			if state.Error == nil && state.ErrorType == nil {
				return c.fetch(ctx, key, submitted.ResponseURL, job, canceled, result)
			}
			if canceled {
				return ErrStopped
			}
			return errUnprocessed
		case state.Status != "IN_QUEUE" && state.Status != "IN_PROGRESS":
			return fail(http.StatusBadGateway, "fal.ai reported an unknown request state.")
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-job.stop:
			askToStop()
		case <-time.After(wait):
		}
		wait = min(wait*3/2, longest)
	}
}

// fetch gets the result of a request that fal.ai has completed.
func (c *Client) fetch(ctx context.Context, key, address string, job job, canceled bool, result any) error {
	get := func() error {
		return c.call(ctx, key, http.MethodGet, address, nil, maxResponseBytes, result, false)
	}
	var err error
	if job.retry {
		// After a cancellation job.stop is nil: a picture that fal.ai finished
		// anyway is worth asking for until the time is up.
		err = c.insist(ctx, job.stop, get)
	} else {
		err = get()
	}
	var rejected *upstreamError
	if (canceled || stopped(job.stop)) && errors.As(err, &rejected) && rejected.status < http.StatusInternalServerError {
		return ErrStopped
	}
	return err
}

// errUnprocessed is a request that the model finished with an error.
var errUnprocessed = fail(http.StatusBadGateway, "fal.ai could not process this photo.")

// outlive returns a context with the deadline of ctx that survives its
// cancellation by the given time. A submit that was cut off would leave a request
// running at fal.ai with no address to cancel it at.
func outlive(ctx context.Context, grace time.Duration) (context.Context, context.CancelFunc) {
	deadline, _ := ctx.Deadline()
	longer, cancel := context.WithDeadline(context.WithoutCancel(ctx), deadline)
	stop := context.AfterFunc(ctx, func() {
		if errors.Is(ctx.Err(), context.Canceled) {
			time.AfterFunc(grace, cancel)
		}
	})
	return longer, func() {
		stop()
		cancel()
	}
}

// onQueue reports whether the key may be sent to address.
func (c *Client) onQueue(address string) bool {
	u, err := url.Parse(address)
	return err == nil && u.Scheme == c.base.Scheme && u.Host == c.base.Host && u.User == nil && u.Opaque == ""
}

// cancel runs when the request's own context may be over.
func (c *Client) cancel(key, address string) {
	ctx, stop := context.WithTimeout(context.Background(), cancelTimeout)
	defer stop()
	// Nothing can be done about a failed cancellation.
	_ = c.call(ctx, key, http.MethodPut, address, nil, maxStatusBytes, nil, false)
}

// upstreamError keeps the status that fal.ai answered with.
type upstreamError struct {
	status int
	told   *Error
	// submit is set on the answer to a submission.
	submit bool
}

func (e *upstreamError) Error() string { return e.told.Message }

func (e *upstreamError) Unwrap() error { return e.told }

func rejection(status int) error {
	var told *Error
	switch status {
	case http.StatusUnauthorized, http.StatusForbidden:
		told = fail(http.StatusUnauthorized, "fal.ai rejected the key or the account may not use this model.")
	case http.StatusRequestEntityTooLarge:
		told = fail(http.StatusRequestEntityTooLarge, "The photo is too large for fal.ai.")
	case http.StatusBadRequest, http.StatusUnprocessableEntity:
		told = fail(http.StatusBadGateway, "fal.ai could not process this photo (status %d).", status)
	default:
		told = fail(http.StatusBadGateway, "fal.ai answered with status %d.", status)
		told.passing = status == http.StatusTooManyRequests || status >= http.StatusInternalServerError
	}
	return &upstreamError{status: status, told: told}
}

// call sends one request with the key and decodes a successful JSON answer.
func (c *Client) call(ctx context.Context, key, method, address string, body []byte, limit int64, into any, noHistory bool) error {
	if !c.onQueue(address) {
		return fail(http.StatusBadGateway, "The key is only sent to the fal.ai queue.")
	}
	request, err := http.NewRequestWithContext(ctx, method, address, bytes.NewReader(body))
	if err != nil {
		return fail(http.StatusBadGateway, "fal.ai returned an unusable address.")
	}
	request.Header.Set("Authorization", "Key "+key)
	if method == http.MethodPost {
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("X-Fal-Object-Lifecycle-Preference", lifecycle)
		if noHistory {
			request.Header.Set("X-Fal-Store-IO", "0")
		}
	}
	response, err := c.queue.Do(request)
	if err != nil {
		return ended(ctx, temporary(fail(http.StatusBadGateway, "fal.ai cannot be reached.")))
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return rejection(response.StatusCode)
	}
	if into == nil {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return ended(ctx, temporary(fail(http.StatusBadGateway, "The answer from fal.ai was cut off.")))
	}
	if int64(len(data)) > limit {
		return fail(http.StatusBadGateway, "The answer from fal.ai is too large.")
	}
	if err := json.Unmarshal(data, into); err != nil {
		return fail(http.StatusBadGateway, "The answer from fal.ai cannot be read.")
	}
	return nil
}
