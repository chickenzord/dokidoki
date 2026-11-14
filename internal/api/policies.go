package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/chickenzord/dokidoki/internal/policy"
	"github.com/go-chi/chi/v5"
)

type listPoliciesResponse struct {
	Rules     []policy.Rule     `json:"rules"`
	Templates []policy.Template `json:"templates"`
}

// handleListPolicies handles GET /api/policies and GET /api/v1/policies.
func (s *Server) handleListPolicies(w http.ResponseWriter, r *http.Request) {
	if s.policyStore == nil {
		writeError(w, http.StatusInternalServerError, "policy engine not configured")
		return
	}

	rules, err := s.policyStore.ListRules()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list policy rules: "+err.Error())
		return
	}

	templates, err := policy.ListTemplates()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list templates: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, listPoliciesResponse{
		Rules:     rules,
		Templates: templates,
	})
}

// handleCreatePolicy handles POST /api/policies and POST /api/v1/policies.
// Can create a rule directly or import from a template (if template_id is provided).
func (s *Server) handleCreatePolicy(w http.ResponseWriter, r *http.Request) {
	if s.policyStore == nil {
		writeError(w, http.StatusInternalServerError, "policy engine not configured")
		return
	}

	var req struct {
		TemplateID string `json:"template_id,omitempty"`
		policy.Rule
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}

	rule := req.Rule

	// If template_id provided and rule is empty/partial, import template
	if req.TemplateID != "" {
		tmpl, err := policy.GetTemplate(req.TemplateID)
		if err != nil {
			writeError(w, http.StatusBadRequest, "template not found: "+err.Error())
			return
		}
		rule = tmpl.Rule
		if req.ID != "" {
			rule.ID = req.ID
		}
		if req.Name != "" {
			rule.Name = req.Name
		}
	}

	if strings.TrimSpace(rule.ID) == "" {
		writeError(w, http.StatusBadRequest, "rule id is required")
		return
	}
	if strings.TrimSpace(rule.Name) == "" {
		writeError(w, http.StatusBadRequest, "rule name is required")
		return
	}

	// Default severity
	if rule.Severity == "" {
		rule.Severity = policy.SeverityWarn
	}
	if rule.Order == 0 {
		rule.Order = 100
	}

	if err := s.policyStore.SaveRule(rule); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to save policy rule: "+err.Error())
		return
	}

	writeJSON(w, http.StatusCreated, rule)
}

// handleGetPolicy handles GET /api/policies/{id} and GET /api/v1/policies/{id}.
func (s *Server) handleGetPolicy(w http.ResponseWriter, r *http.Request) {
	if s.policyStore == nil {
		writeError(w, http.StatusInternalServerError, "policy engine not configured")
		return
	}

	id := chi.URLParam(r, "id")
	rule, err := s.policyStore.GetRule(id)
	if err != nil {
		if errors.Is(err, policy.ErrNotFound) {
			writeError(w, http.StatusNotFound, "policy rule not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to get policy rule: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, rule)
}

// handleUpdatePolicy handles PUT /api/policies/{id} and PUT /api/v1/policies/{id}.
func (s *Server) handleUpdatePolicy(w http.ResponseWriter, r *http.Request) {
	if s.policyStore == nil {
		writeError(w, http.StatusInternalServerError, "policy engine not configured")
		return
	}

	id := chi.URLParam(r, "id")
	existing, err := s.policyStore.GetRule(id)
	if err != nil {
		if errors.Is(err, policy.ErrNotFound) {
			writeError(w, http.StatusNotFound, "policy rule not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to get policy rule: "+err.Error())
		return
	}

	var req policy.Rule
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}

	// ID must match url
	req.ID = id
	if req.Name == "" {
		req.Name = existing.Name
	}
	if req.Severity == "" {
		req.Severity = existing.Severity
	}
	if req.Target == "" {
		req.Target = existing.Target
	}

	if err := s.policyStore.SaveRule(req); err != nil {
		writeError(w, http.StatusInternalServerError, "failed to update policy rule: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, req)
}

// handleDeletePolicy handles DELETE /api/policies/{id} and DELETE /api/v1/policies/{id}.
func (s *Server) handleDeletePolicy(w http.ResponseWriter, r *http.Request) {
	if s.policyStore == nil {
		writeError(w, http.StatusInternalServerError, "policy engine not configured")
		return
	}

	id := chi.URLParam(r, "id")
	if err := s.policyStore.DeleteRule(id); err != nil {
		if errors.Is(err, policy.ErrNotFound) {
			writeError(w, http.StatusNotFound, "policy rule not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to delete policy rule: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted", "id": id})
}

type reviewPolicyRequest struct {
	StackName   string `json:"stack_name"`
	ComposeYAML string `json:"compose_yaml"`
}

// handleReviewPolicy handles POST /api/policy/review and POST /api/v1/policy/review.
func (s *Server) handleReviewPolicy(w http.ResponseWriter, r *http.Request) {
	if s.policyStore == nil {
		writeError(w, http.StatusInternalServerError, "policy engine not configured")
		return
	}

	var req reviewPolicyRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}

	rules, err := s.policyStore.ListRules()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "failed to list policy rules: "+err.Error())
		return
	}

	result, err := policy.EvaluateCompose(req.ComposeYAML, req.StackName, rules)
	if err != nil {
		writeError(w, http.StatusBadRequest, "failed to evaluate policy: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, result)
}

type applyPolicyRequest struct {
	ComposeYAML string `json:"compose_yaml"`
	RuleID      string `json:"rule_id"`
	ServiceName string `json:"service_name,omitempty"`
	Target      string `json:"target,omitempty"`
}

// handleApplyPolicy handles POST /api/policy/apply and POST /api/v1/policy/apply.
// Statelessly applies a rule fix to the provided Compose YAML AST using yaml structured merge.
func (s *Server) handleApplyPolicy(w http.ResponseWriter, r *http.Request) {
	if s.policyStore == nil {
		writeError(w, http.StatusInternalServerError, "policy engine not configured")
		return
	}

	var req applyPolicyRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body: "+err.Error())
		return
	}

	if strings.TrimSpace(req.ComposeYAML) == "" {
		writeError(w, http.StatusBadRequest, "compose_yaml is required")
		return
	}
	if strings.TrimSpace(req.RuleID) == "" {
		writeError(w, http.StatusBadRequest, "rule_id is required")
		return
	}

	rule, err := s.policyStore.GetRule(req.RuleID)
	if err != nil {
		if errors.Is(err, policy.ErrNotFound) {
			writeError(w, http.StatusNotFound, "rule not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "failed to get policy rule: "+err.Error())
		return
	}

	res, err := policy.ApplyFix(req.ComposeYAML, rule, req.ServiceName, req.Target)
	if err != nil {
		writeError(w, http.StatusBadRequest, "failed to apply fix: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, res)
}
