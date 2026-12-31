package fal_test

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
)

func priced(usd string) string {
	return `{"currency":"USD","status":"complete","cost_total":"` + usd + `"}`
}

func TestCatalog(t *testing.T) {
	generate, edit := 0, 0
	for _, model := range fal.Catalog() {
		if model.Label == "" || !fal.ValidEndpoint(model.Endpoint) || len(model.Sizes) == 0 {
			t.Errorf("%+v", model)
		}
		if _, err := time.Parse(time.DateOnly, model.AsOf); err != nil {
			t.Errorf("%s: asOf = %q", model.Endpoint, model.AsOf)
		}
		switch {
		case model.Kind == "generate" && model.MaxImages == 0:
			generate++
		case model.Kind == "edit" && model.MinImages == 1 && model.MaxImages == fal.MaxImages:
			edit++
		default:
			t.Errorf("%s: %s with %d to %d pictures", model.Endpoint, model.Kind, model.MinImages, model.MaxImages)
		}
	}
	if generate != 4 || edit != 4 {
		t.Errorf("%d models generate and %d edit", generate, edit)
	}
}

func TestEstimateAsksFalFirst(t *testing.T) {
	f := newFake(t)
	f.estimate = priced("0.090000000")
	price, err := f.client(nil).Estimate(t.Context(), fal.EstimateRequest{Endpoint: "bytedance/seedream/v5/pro/edit", Size: "2K", Images: 3})
	if err != nil || price.USD == nil || *price.USD != 0.09 || price.Source != "live" || price.AsOf != "" {
		t.Fatalf("price = %+v, %v", price, err)
	}
	calls := f.recorded()
	if len(calls) != 1 || calls[0].path != fal.EstimatePath || calls[0].authorization != "Key "+testKey {
		t.Fatalf("calls = %+v", calls)
	}
	var sent struct {
		Items []struct {
			Endpoint string `json:"endpoint_id"`
			Input    struct {
				Prompt string   `json:"prompt"`
				Images []string `json:"image_urls"`
				Size   string   `json:"image_size"`
			} `json:"input"`
		} `json:"items"`
	}
	if err := json.Unmarshal(calls[0].body, &sent); err != nil {
		t.Fatal(err)
	}
	if len(sent.Items) != 1 || sent.Items[0].Endpoint != "bytedance/seedream/v5/pro/edit" ||
		sent.Items[0].Input.Size != "auto_2K" || len(sent.Items[0].Input.Images) != 3 {
		t.Errorf("sent %s", calls[0].body)
	}
}

func TestEstimateFallsBackToTheStoredPrice(t *testing.T) {
	other, reached := bystander(t)
	for name, change := range map[string]func(*fake){
		"error":    func(f *fake) { f.estimateStatus = 500 },
		"redirect": func(f *fake) { f.estimateStatus, f.urls = 307, map[string]string{"location": other.URL} },
		"junk":     func(f *fake) { f.estimate = "junk" },
		"partial":  func(f *fake) { f.estimate = `{"currency":"USD","status":"partial","cost_total":"0.01"}` },
		"no total": func(f *fake) { f.estimate = `{"currency":"USD","status":"complete","cost_total":null}` },
		"zero":     func(f *fake) { f.estimate = priced("0.000000000") },
		"currency": func(f *fake) { f.estimate = `{"currency":"EUR","status":"complete","cost_total":"0.01"}` },
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			change(f)
			price, err := f.client(nil).Estimate(t.Context(), fal.EstimateRequest{Endpoint: "bytedance/seedream/v5/pro/edit", Images: 3})
			if err != nil || price.USD == nil || *price.USD != 0.0765 || price.Source != "stored" || price.AsOf != "2026-12-31" {
				t.Errorf("price = %v, %+v, %v", price.USD, price, err)
			}
		})
	}
	if reached.Load() != 0 {
		t.Error("the estimate followed a redirect")
	}
}

func TestEstimateWithoutAKeyOrAPrice(t *testing.T) {
	f := newFake(t)
	f.estimateStatus = 500
	noKey := f.client(func() (string, error) { return "", nil })
	price, err := noKey.Estimate(t.Context(), fal.EstimateRequest{Endpoint: "fal-ai/nano-banana-2", Size: "2K"})
	if err != nil || price.USD == nil || *price.USD != 0.12 || len(f.recorded()) != 0 {
		t.Errorf("without a key: %+v, %v", price, err)
	}
	price, err = f.client(nil).Estimate(t.Context(), fal.EstimateRequest{Endpoint: "someone/custom", Images: 1})
	if err != nil {
		t.Fatal(err)
	}
	if data, err := json.Marshal(price); err != nil || string(data) != `{"usd":null}` {
		t.Errorf("unknown price = %s, %v", data, err)
	}
	for _, request := range []fal.EstimateRequest{
		{Endpoint: "https://evil.example"},
		{Endpoint: "fal-ai/nano-banana-2", Images: 1},
		{Endpoint: "fal-ai/nano-banana-2", Size: "8K"},
		{Endpoint: "someone/custom", Images: fal.MaxImages + 1},
		{Endpoint: "someone/custom", Images: -1},
	} {
		if _, err := noKey.Estimate(t.Context(), request); err == nil {
			t.Errorf("%+v was priced", request)
		}
	}
}

// The key must reach no host but the two that need it.
func TestEstimateHost(t *testing.T) {
	var addresses []string
	client := fal.New(func() (string, error) { return testKey, nil })
	fal.Intercept(client, func(r *http.Request) (*http.Response, error) {
		addresses = append(addresses, r.Method+" "+r.URL.String())
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(priced("0.5")))}, nil
	})
	if _, err := client.Estimate(t.Context(), fal.EstimateRequest{Endpoint: "fal-ai/nano-banana-2"}); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(addresses, []string{"POST https://api.fal.ai/v1/models/pricing/estimate"}) {
		t.Errorf("requests = %v", addresses)
	}
}
