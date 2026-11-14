package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/chickenzord/dokidoki/internal/api"
	"github.com/chickenzord/dokidoki/internal/config"
	"github.com/chickenzord/dokidoki/internal/policy"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupPolicyTestServer(t *testing.T) (http.Handler, *policy.Store) {
	t.Helper()
	tmpDir := t.TempDir()
	store := policy.NewStore(tmpDir)

	cfg := config.DefaultConfig()
	cfg.StacksDir = tmpDir
	cfg.PoliciesDir = tmpDir

	server := api.NewServer(cfg, nil, nil, nil, "").WithPolicyStore(store)
	return server.Routes(), store
}

func TestPolicyEndpoints_CRUD(t *testing.T) {
	router, store := setupPolicyTestServer(t)

	// 1. GET /api/policies - initially empty rules, but templates present
	req := httptest.NewRequest(http.MethodGet, "/api/policies", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	var listResp struct {
		Rules     []policy.Rule     `json:"rules"`
		Templates []policy.Template `json:"templates"`
	}
	err := json.NewDecoder(rec.Body).Decode(&listResp)
	require.NoError(t, err)
	assert.Empty(t, listResp.Rules)
	assert.GreaterOrEqual(t, len(listResp.Templates), 4)

	// 2. POST /api/policies - import from template
	createBody := map[string]any{
		"template_id": "restart-policy",
	}
	bodyBytes, _ := json.Marshal(createBody)
	req = httptest.NewRequest(http.MethodPost, "/api/policies", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusCreated, rec.Code)
	var createdRule policy.Rule
	err = json.NewDecoder(rec.Body).Decode(&createdRule)
	require.NoError(t, err)
	assert.Equal(t, "restart-policy", createdRule.ID)
	assert.True(t, createdRule.Enabled)

	// 3. GET /api/policies/{id}
	req = httptest.NewRequest(http.MethodGet, "/api/policies/restart-policy", nil)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	var gotRule policy.Rule
	err = json.NewDecoder(rec.Body).Decode(&gotRule)
	require.NoError(t, err)
	assert.Equal(t, "restart-policy", gotRule.ID)

	// 4. PUT /api/policies/{id} - update enabled to false
	updateBody := createdRule
	updateBody.Enabled = false
	bodyBytes, _ = json.Marshal(updateBody)
	req = httptest.NewRequest(http.MethodPut, "/api/policies/restart-policy", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	var updatedRule policy.Rule
	err = json.NewDecoder(rec.Body).Decode(&updatedRule)
	require.NoError(t, err)
	assert.False(t, updatedRule.Enabled)

	// 5. DELETE /api/policies/{id}
	req = httptest.NewRequest(http.MethodDelete, "/api/policies/restart-policy", nil)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)

	// Verify not found after delete
	req = httptest.NewRequest(http.MethodGet, "/api/policies/restart-policy", nil)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusNotFound, rec.Code)

	_ = store
}

func TestPolicyEndpoints_Review(t *testing.T) {
	router, store := setupPolicyTestServer(t)

	// Seed template rule
	tmpl, err := policy.GetTemplate("restart-policy")
	require.NoError(t, err)
	require.NoError(t, store.SaveRule(tmpl.Rule))

	composeContent := `services:
  web:
    image: nginx:latest
    restart: "no"
`

	// 1. POST /api/policy/review
	reviewReq := map[string]string{
		"stack_name":   "test-stack",
		"compose_yaml": composeContent,
	}
	bodyBytes, _ := json.Marshal(reviewReq)
	req := httptest.NewRequest(http.MethodPost, "/api/policy/review", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
	var reviewResp policy.ReviewResult
	err = json.NewDecoder(rec.Body).Decode(&reviewResp)
	require.NoError(t, err)
	assert.False(t, reviewResp.Passed)
	require.Len(t, reviewResp.Findings, 1)
	assert.Equal(t, "restart-policy", reviewResp.Findings[0].RuleID)
	assert.True(t, reviewResp.Findings[0].CanFix)
	assert.Contains(t, reviewResp.Findings[0].PatchPreview, "restart: unless-stopped")

	// 2. Also verify /api/v1/policy/review works identically
	req = httptest.NewRequest(http.MethodPost, "/api/v1/policy/review", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusOK, rec.Code)
}
