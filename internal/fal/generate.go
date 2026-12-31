package fal

import (
	"bytes"
	"context"
	"errors"
	"image"
	"net/http"
	"strings"
	"unicode/utf8"
)

const (
	minPrompt = 3
	maxPrompt = 50_000
)

// MayCharge ends the message of every failure that could have cost money.
const MayCharge = "fal.ai may still charge for this request."

// ImageRequest is a generation as the user asks for it.
type ImageRequest struct {
	Endpoint string
	Prompt   string
	// Size is one of the sizes of a listed model, or empty for its first one.
	// Custom endpoints get the prompt and the pictures only.
	Size string
	// Images are PNG or JPEG files, none for a picture from the prompt alone.
	Images [][]byte
}

// Job is a checked generation that is ready to send.
type Job struct {
	Endpoint, Prompt, Size string
	Images                 int

	input     map[string]any
	noHistory bool
}

// Picture is a generated image file.
type Picture struct {
	Data []byte
	// Type is its media type.
	Type string
}

// Prepare checks a generation and encodes its pictures anew for sending, without
// their metadata. It returns an *Error for a request that cannot be sent, so
// that nothing has left when it fails.
func (c *Client) Prepare(ctx context.Context, request ImageRequest) (*Job, error) {
	chosen, err := choose(request.Endpoint, request.Size, len(request.Images), MaxImages)
	if err != nil {
		return nil, err
	}
	prompt := strings.TrimSpace(request.Prompt)
	if length := utf8.RuneCountInString(prompt); length < minPrompt || length > maxPrompt {
		return nil, fail(http.StatusBadRequest, "The prompt must have %d to %d characters.", minPrompt, maxPrompt)
	}
	if _, err := c.apiKey(); err != nil {
		return nil, err
	}

	// The places bound the memory that decoding pictures takes.
	if len(request.Images) > 0 {
		select {
		case c.jobs <- struct{}{}:
			defer func() { <-c.jobs }()
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	sent := make([]string, len(request.Images))
	for i, data := range request.Images {
		picture, err := prepare(data)
		if err != nil {
			return nil, err
		}
		if chosen.model != nil && min(sentSize(picture.width, picture.height)) < chosen.model.minSide {
			return nil, fail(http.StatusBadRequest, "This model needs pictures of %d pixels on each side at least.", chosen.model.minSide)
		}
		sent[i] = picture.dataURI
	}
	return &Job{
		Endpoint: request.Endpoint, Prompt: prompt, Size: chosen.size.Size, Images: len(sent),
		input: chosen.input(prompt, sent), noHistory: true,
	}, nil
}

// Generate sends a job and returns the picture. It takes at most three minutes
// and cancels the request at fal.ai when it gives up: see Wait. Closing stop
// cancels too, but a picture that fal.ai finishes anyway is still returned. It
// returns an *Error, ErrStopped or ErrUnconfirmed, or ctx.Err when the caller
// gave up.
func (c *Client) Generate(ctx context.Context, request *Job, stop <-chan struct{}) (Picture, error) {
	c.begin()
	defer c.end()
	limited, cancel := context.WithTimeout(ctx, c.imageTimeout)
	defer cancel()
	posted := false
	picture, err := c.generate(limited, request, stop, &posted)
	switch {
	case err == nil:
		return picture, nil
	case errors.Is(ctx.Err(), context.Canceled):
		return Picture{}, ctx.Err()
	case errors.Is(err, ErrStopped):
		return Picture{}, err
	case limited.Err() != nil && stopped(stop):
		if posted {
			return Picture{}, ErrUnconfirmed
		}
		return Picture{}, ErrStopped
	}
	var failure *Error
	switch {
	case limited.Err() != nil:
		failure = fail(http.StatusGatewayTimeout, "fal.ai did not finish in %d seconds.", int(c.imageTimeout.Seconds()))
	case errors.As(err, &failure):
		failure = explain(err, failure)
	default:
		failure = fail(http.StatusBadGateway, "The request to fal.ai failed.")
	}
	// Only the submission is answered with these, and fal.ai then has no request.
	var rejected *upstreamError
	refused := errors.As(err, &rejected) && rejected.submit && rejected.status >= 400 && rejected.status < 500
	if posted && !refused {
		failure = fail(failure.Status, "%s %s", failure.Message, MayCharge)
	}
	return Picture{}, failure
}

// explain replaces the messages that speak of a single photo.
func explain(err error, known *Error) *Error {
	var rejected *upstreamError
	refused := errors.Is(err, errUnprocessed)
	if errors.As(err, &rejected) {
		switch rejected.status {
		case http.StatusBadRequest, http.StatusUnprocessableEntity:
			refused = true
		case http.StatusRequestEntityTooLarge:
			return fail(http.StatusRequestEntityTooLarge, "The pictures are too large for fal.ai.")
		}
	}
	if refused {
		return fail(http.StatusBadGateway, "The model refused this request or could not process it. Change the prompt or the pictures.")
	}
	return known
}

func (c *Client) generate(ctx context.Context, request *Job, stop <-chan struct{}, posted *bool) (Picture, error) {
	key, err := c.apiKey()
	if err != nil {
		return Picture{}, err
	}
	var response struct {
		Images []struct {
			URL string `json:"url"`
		} `json:"images"`
	}
	queued := job{
		endpoint: request.Endpoint, input: request.input, noHistory: request.noHistory,
		stop: stop, retry: true, posted: posted,
	}
	if err := c.run(ctx, key, queued, &response); err != nil {
		return Picture{}, err
	}
	if len(response.Images) == 0 || response.Images[0].URL == "" {
		return Picture{}, fail(http.StatusBadGateway, "The fal.ai model returned no image.")
	}
	// A cancellation before this point did not keep fal.ai from finishing.
	if stopped(stop) {
		stop = nil
	}
	var data []byte
	err = c.insist(ctx, stop, func() (err error) {
		data, err = c.download(ctx, response.Images[0].URL)
		return err
	})
	if err != nil {
		return Picture{}, err
	}
	unreadable := fail(http.StatusBadGateway, "The result from fal.ai is not a readable image.")
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || format != "png" && format != "jpeg" && format != "webp" || oversized(config) {
		return Picture{}, unreadable
	}
	// A file that is cut off can have a sound header.
	if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
		return Picture{}, unreadable
	}
	return Picture{Data: data, Type: "image/" + format}, nil
}
