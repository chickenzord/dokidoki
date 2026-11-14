package policy

import (
	"embed"
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"gopkg.in/yaml.v3"
)

//go:embed templates/*.yaml
var templatesFS embed.FS

// ListTemplates returns all embedded starter policy templates.
func ListTemplates() ([]Template, error) {
	entries, err := templatesFS.ReadDir("templates")
	if err != nil {
		return nil, fmt.Errorf("read embedded templates: %w", err)
	}

	var templates []Template
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".yaml") {
			continue
		}

		data, err := templatesFS.ReadFile(filepath.Join("templates", entry.Name()))
		if err != nil {
			return nil, fmt.Errorf("read template file %s: %w", entry.Name(), err)
		}

		var rule Rule
		if err := yaml.Unmarshal(data, &rule); err != nil {
			return nil, fmt.Errorf("unmarshal template %s: %w", entry.Name(), err)
		}

		if rule.ID == "" {
			rule.ID = strings.TrimSuffix(entry.Name(), ".yaml")
		}

		templates = append(templates, Template{
			ID:          rule.ID,
			Name:        rule.Name,
			Description: rule.Description,
			Severity:    rule.Severity,
			Rule:        rule,
		})
	}

	sort.Slice(templates, func(i, j int) bool {
		if templates[i].Rule.Order != templates[j].Rule.Order {
			return templates[i].Rule.Order < templates[j].Rule.Order
		}
		return templates[i].ID < templates[j].ID
	})

	return templates, nil
}

// GetTemplate returns an embedded starter template by ID.
func GetTemplate(id string) (*Template, error) {
	templates, err := ListTemplates()
	if err != nil {
		return nil, err
	}
	for _, t := range templates {
		if t.ID == id {
			return &t, nil
		}
	}
	return nil, fmt.Errorf("template not found: %s", id)
}
