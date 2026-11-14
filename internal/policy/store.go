package policy

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"gopkg.in/yaml.v3"
)

var (
	ErrNotFound      = errors.New("policy rule not found")
	ErrInvalidRule   = errors.New("invalid policy rule")
	ErrAlreadyExists = errors.New("policy rule already exists")
)

// Store manages loading, saving, listing and deleting policy rules on the filesystem.
type Store struct {
	dir string
	mu  sync.RWMutex
}

// NewStore initializes a Store pointing to the rules directory.
func NewStore(dir string) *Store {
	return &Store{dir: dir}
}

// EnsureDir ensures the policy directory exists.
func (s *Store) EnsureDir() error {
	return os.MkdirAll(s.dir, 0755)
}

// Dir returns the underlying directory.
func (s *Store) Dir() string {
	return s.dir
}

// ListRules loads all rules from the filesystem sorted ascending by Order, then ID.
func (s *Store) ListRules() ([]Rule, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	if _, err := os.Stat(s.dir); os.IsNotExist(err) {
		return []Rule{}, nil
	}

	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return nil, fmt.Errorf("read policies dir: %w", err)
	}

	var rules []Rule
	for _, entry := range entries {
		if entry.IsDir() || (!strings.HasSuffix(entry.Name(), ".yaml") && !strings.HasSuffix(entry.Name(), ".yml")) {
			continue
		}

		filePath := filepath.Join(s.dir, entry.Name())
		data, err := os.ReadFile(filePath)
		if err != nil {
			return nil, fmt.Errorf("read rule file %s: %w", entry.Name(), err)
		}

		var rule Rule
		if err := yaml.Unmarshal(data, &rule); err != nil {
			continue // skip malformed rule files gracefully
		}

		if rule.ID == "" {
			rule.ID = strings.TrimSuffix(strings.TrimSuffix(entry.Name(), ".yaml"), ".yml")
		}

		rules = append(rules, rule)
	}

	sort.Slice(rules, func(i, j int) bool {
		if rules[i].Order != rules[j].Order {
			return rules[i].Order < rules[j].Order
		}
		return rules[i].ID < rules[j].ID
	})

	return rules, nil
}

// GetRule returns a specific rule by ID.
func (s *Store) GetRule(id string) (*Rule, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	filePath := s.rulePath(id)
	data, err := os.ReadFile(filePath)
	if err != nil {
		if os.IsNotExist(err) {
			// check .yml fallback
			ymlPath := filepath.Join(s.dir, id+".yml")
			data, err = os.ReadFile(ymlPath)
			if err != nil {
				return nil, ErrNotFound
			}
		} else {
			return nil, fmt.Errorf("read rule %s: %w", id, err)
		}
	}

	var rule Rule
	if err := yaml.Unmarshal(data, &rule); err != nil {
		return nil, fmt.Errorf("unmarshal rule %s: %w", id, err)
	}

	if rule.ID == "" {
		rule.ID = id
	}

	return &rule, nil
}

// SaveRule writes or updates a rule file.
func (s *Store) SaveRule(rule Rule) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if strings.TrimSpace(rule.ID) == "" {
		return fmt.Errorf("%w: id is required", ErrInvalidRule)
	}
	if strings.TrimSpace(rule.Name) == "" {
		return fmt.Errorf("%w: name is required", ErrInvalidRule)
	}

	if err := s.EnsureDir(); err != nil {
		return fmt.Errorf("create policies dir: %w", err)
	}

	data, err := yaml.Marshal(rule)
	if err != nil {
		return fmt.Errorf("marshal rule: %w", err)
	}

	filePath := s.rulePath(rule.ID)
	if err := os.WriteFile(filePath, data, 0644); err != nil {
		return fmt.Errorf("write rule file: %w", err)
	}

	return nil
}

// DeleteRule removes a rule file by ID.
func (s *Store) DeleteRule(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	filePath := s.rulePath(id)
	err := os.Remove(filePath)
	if err != nil && os.IsNotExist(err) {
		// check .yml fallback
		ymlPath := filepath.Join(s.dir, id+".yml")
		err = os.Remove(ymlPath)
	}
	if err != nil {
		if os.IsNotExist(err) {
			return ErrNotFound
		}
		return fmt.Errorf("delete rule %s: %w", id, err)
	}
	return nil
}

// ToggleRule toggles or explicitly sets the enabled flag of a rule.
func (s *Store) ToggleRule(id string, enabled *bool) (*Rule, error) {
	rule, err := s.GetRule(id)
	if err != nil {
		return nil, err
	}

	if enabled != nil {
		rule.Enabled = *enabled
	} else {
		rule.Enabled = !rule.Enabled
	}

	if err := s.SaveRule(*rule); err != nil {
		return nil, err
	}

	return rule, nil
}

func (s *Store) rulePath(id string) string {
	return filepath.Join(s.dir, id+".yaml")
}
