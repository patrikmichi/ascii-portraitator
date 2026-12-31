package fal

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"math"
	"net/http"
	"slices"
	"strconv"
	"time"
)

const (
	// estimateURL is the one address besides the queue that gets the key.
	estimateURL = "https://api.fal.ai/v1/models/pricing/estimate"
	// The editor waits for the price, and a stored one is there to fall back on.
	estimateTimeout = 5 * time.Second

	// MaxImages is how many pictures one generation can take.
	MaxImages = 4
)

// Model is a listed image model.
type Model struct {
	Endpoint string `json:"endpoint"`
	Label    string `json:"label"`
	// Kind is "generate" for a model that works from a prompt alone and "edit"
	// for one that changes pictures.
	Kind      string `json:"kind"`
	MinImages int    `json:"minImages"`
	MaxImages int    `json:"maxImages"`
	Sizes     []Size `json:"sizes"`
	// ExtraImageUSD is added to the price for every picture after the first.
	ExtraImageUSD float64 `json:"extraImageUsd,omitempty"`
	// AsOf is the day the prices were read.
	AsOf string `json:"asOf"`

	// sizeField is the input of the endpoint that chooses the size.
	sizeField string
	// minSide is the shortest side a picture may be sent with.
	minSide int
}

// Size is one output size of a model and the price of one picture of it.
type Size struct {
	Size string  `json:"size"`
	USD  float64 `json:"usd"`

	value string
}

//go:embed models.json
var modelsJSON []byte

var catalog = readCatalog()

func readCatalog() []Model {
	var list []struct {
		Model
		SizeField string `json:"sizeField"`
		MinSide   int    `json:"minSide"`
		Sizes     []struct {
			Size
			Value string `json:"value"`
		} `json:"sizes"`
	}
	if err := json.Unmarshal(modelsJSON, &list); err != nil {
		panic(err) // the file is part of the program
	}
	models := make([]Model, len(list))
	for i, read := range list {
		model := read.Model
		model.sizeField, model.minSide = read.SizeField, read.MinSide
		for _, size := range read.Sizes {
			size.Size.value = size.Value
			model.Sizes = append(model.Sizes, size.Size)
		}
		models[i] = model
	}
	return models
}

// Catalog returns the listed image models.
func Catalog() []Model { return slices.Clone(catalog) }

// choice is what a generation asks of an endpoint.
type choice struct {
	// model is nil for a custom endpoint.
	model *Model
	size  Size
}

// choose checks that an endpoint takes this size and number of pictures. An
// empty size stands for the first one of a listed model. Custom endpoints have
// no sizes.
func choose(endpoint, size string, images, minImages int) (choice, error) {
	if !ValidEndpoint(endpoint) {
		return choice{}, fail(http.StatusBadRequest, "The endpoint must be a fal.ai model ID such as owner/model.")
	}
	if images < 0 || images > MaxImages {
		return choice{}, fail(http.StatusBadRequest, "A request can have %d pictures at most.", MaxImages)
	}
	at := slices.IndexFunc(catalog, func(m Model) bool { return m.Endpoint == endpoint })
	if at < 0 {
		return choice{}, nil
	}
	model := &catalog[at]
	if images > model.MaxImages {
		return choice{}, fail(http.StatusBadRequest, "This model takes no pictures.")
	}
	if images < min(model.MinImages, minImages) {
		return choice{}, fail(http.StatusBadRequest, "This model needs a picture.")
	}
	chosen := 0
	if size != "" {
		chosen = slices.IndexFunc(model.Sizes, func(s Size) bool { return s.Size == size })
	}
	if chosen < 0 {
		return choice{}, fail(http.StatusBadRequest, "This model has no such size.")
	}
	return choice{model: model, size: model.Sizes[chosen]}, nil
}

// input builds what is sent to the endpoint.
func (c choice) input(prompt string, images []string) map[string]any {
	input := map[string]any{"prompt": prompt}
	if len(images) > 0 {
		input["image_urls"] = images
	}
	if c.model != nil {
		input[c.model.sizeField] = c.size.value
	}
	return input
}

// Price is what one generation is expected to cost.
type Price struct {
	// USD is nil when the price is unknown.
	USD *float64 `json:"usd"`
	// Source is "live" for an estimate from fal.ai and "stored" for the price
	// read on AsOf.
	Source string `json:"source,omitempty"`
	AsOf   string `json:"asOf,omitempty"`
}

func (c choice) stored(images int) Price {
	if c.model == nil {
		return Price{}
	}
	usd := c.size.USD + c.model.ExtraImageUSD*float64(max(images-1, 0))
	usd = math.Round(usd*1e6) / 1e6
	return Price{USD: &usd, Source: "stored", AsOf: c.model.AsOf}
}

// EstimateRequest is a generation to price. It holds no prompt and no picture,
// so that asking for a price sends neither.
type EstimateRequest struct {
	Endpoint string `json:"endpoint"`
	Size     string `json:"size"`
	Images   int    `json:"images"`
}

// Estimate asks fal.ai what a generation costs and falls back to the stored
// price. It fails only for a request that no generation could be made from.
func (c *Client) Estimate(ctx context.Context, request EstimateRequest) (Price, error) {
	// The pictures may not be chosen yet when the price is first shown.
	chosen, err := choose(request.Endpoint, request.Size, request.Images, 0)
	if err != nil {
		return Price{}, err
	}
	if usd, ok := c.liveEstimate(ctx, request.Endpoint, chosen, request.Images); ok {
		return Price{USD: &usd, Source: "live"}, nil
	}
	return chosen.stored(request.Images), nil
}

// blank is a picture that stands in for the user's in an estimate.
var blank = func() string {
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, image.NewGray(image.Rect(0, 0, 256, 256))); err != nil {
		panic(err) // the image is a constant
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(encoded.Bytes())
}()

func (c *Client) liveEstimate(ctx context.Context, endpoint string, chosen choice, images int) (float64, bool) {
	key, err := c.apiKey()
	if err != nil {
		return 0, false
	}
	stand := make([]string, images)
	for i := range stand {
		stand[i] = blank
	}
	body, err := json.Marshal(map[string]any{"items": []any{map[string]any{
		"endpoint_id": endpoint,
		"input":       chosen.input("A price estimate", stand),
	}}})
	if err != nil {
		return 0, false
	}
	ctx, cancel := context.WithTimeout(ctx, estimateTimeout)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.estimate, bytes.NewReader(body))
	if err != nil {
		return 0, false
	}
	request.Header.Set("Authorization", "Key "+key)
	request.Header.Set("Content-Type", "application/json")
	// The client of the queue follows no redirect, which could take the key away.
	response, err := c.queue.Do(request)
	if err != nil {
		return 0, false
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return 0, false
	}
	var answer struct {
		Currency  string `json:"currency"`
		Status    string `json:"status"`
		CostTotal string `json:"cost_total"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxStatusBytes)).Decode(&answer); err != nil {
		return 0, false
	}
	// A partial estimate leaves some of the cost out.
	usd, err := strconv.ParseFloat(answer.CostTotal, 64)
	if err != nil || answer.Status != "complete" || answer.Currency != "USD" || !(usd > 0) || math.IsInf(usd, 0) {
		return 0, false
	}
	return usd, true
}
