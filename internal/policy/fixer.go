package policy

import (
	"bytes"
	"fmt"
	"strings"

	"gopkg.in/yaml.v3"
)

// FormatPatchSnippet returns a formatted YAML string preview of the fix.
func FormatPatchSnippet(fix *Fix) string {
	if fix == nil {
		return ""
	}
	if fix.Action == ActionDelete {
		var keys []string
		for k := range fix.Patch {
			keys = append(keys, k)
		}
		if len(keys) == 0 {
			return "# delete target node"
		}
		return fmt.Sprintf("# delete: %s", strings.Join(keys, ", "))
	}

	data, err := yaml.Marshal(fix.Patch)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

// ApplyFix mutates the compose YAML AST according to the rule's fix definition,
// preserving comments and formatting, and returns the full patched YAML content and the snippet.
func ApplyFix(composeContent string, rule *Rule, targetService, targetPath string) (*ApplyResponse, error) {
	if rule == nil || rule.Fix == nil {
		return nil, fmt.Errorf("no fix defined for rule")
	}

	var root yaml.Node
	if err := yaml.Unmarshal([]byte(composeContent), &root); err != nil {
		return nil, fmt.Errorf("parse compose yaml: %w", err)
	}

	// Find the matching target node in the AST
	targets := FindTargets(&root, rule.Target)
	var matched *TargetMatch
	for _, t := range targets {
		if targetService != "" && t.ServiceName == targetService {
			matched = &t
			break
		}
		if targetPath != "" && t.Path == targetPath {
			matched = &t
			break
		}
	}

	if matched == nil {
		// If only one target exists and none specified, apply to that
		if len(targets) == 1 {
			matched = &targets[0]
		} else {
			return nil, fmt.Errorf("target service %q or path %q not found", targetService, targetPath)
		}
	}

	// Apply fix to matched.Node
	if err := applyFixToNode(matched.Node, rule.Fix); err != nil {
		return nil, fmt.Errorf("apply fix to AST: %w", err)
	}

	var buf bytes.Buffer
	enc := yaml.NewEncoder(&buf)
	enc.SetIndent(2)
	if err := enc.Encode(&root); err != nil {
		return nil, fmt.Errorf("encode patched yaml: %w", err)
	}
	if err := enc.Close(); err != nil {
		return nil, fmt.Errorf("close yaml encoder: %w", err)
	}

	return &ApplyResponse{
		PatchedYAML:  buf.String(),
		PatchSnippet: FormatPatchSnippet(rule.Fix),
	}, nil
}

func applyFixToNode(target *yaml.Node, fix *Fix) error {
	if target == nil {
		return fmt.Errorf("nil target node")
	}

	// Fix patch as yaml.Node
	patchBytes, err := yaml.Marshal(fix.Patch)
	if err != nil {
		return fmt.Errorf("marshal patch: %w", err)
	}

	var patchDoc yaml.Node
	if err := yaml.Unmarshal(patchBytes, &patchDoc); err != nil {
		return fmt.Errorf("unmarshal patch ast: %w", err)
	}

	var patchNode *yaml.Node
	if patchDoc.Kind == yaml.DocumentNode && len(patchDoc.Content) > 0 {
		patchNode = patchDoc.Content[0]
	} else {
		patchNode = &patchDoc
	}

	switch fix.Action {
	case ActionSet:
		if target.Kind == yaml.MappingNode && patchNode.Kind == yaml.MappingNode {
			for i := 0; i < len(patchNode.Content); i += 2 {
				k := patchNode.Content[i]
				v := patchNode.Content[i+1]
				setOrReplaceKey(target, k, v)
			}
			return nil
		}
		*target = *patchNode
		return nil

	case ActionMerge:
		if target.Kind == yaml.MappingNode && patchNode.Kind == yaml.MappingNode {
			mergeMappingNodes(target, patchNode)
			return nil
		}
		*target = *patchNode
		return nil

	case ActionDelete:
		if target.Kind == yaml.MappingNode && patchNode.Kind == yaml.MappingNode {
			for i := 0; i < len(patchNode.Content); i += 2 {
				k := patchNode.Content[i].Value
				deleteKey(target, k)
			}
			return nil
		}
		return nil

	default:
		return fmt.Errorf("unsupported fix action: %s", fix.Action)
	}
}

func setOrReplaceKey(target *yaml.Node, keyNode, valNode *yaml.Node) {
	for i := 0; i < len(target.Content); i += 2 {
		if target.Content[i].Value == keyNode.Value {
			target.Content[i+1] = valNode
			return
		}
	}
	target.Content = append(target.Content, cloneNode(keyNode), cloneNode(valNode))
}

func deleteKey(target *yaml.Node, key string) {
	newContent := make([]*yaml.Node, 0, len(target.Content))
	for i := 0; i < len(target.Content); i += 2 {
		if target.Content[i].Value == key {
			continue
		}
		newContent = append(newContent, target.Content[i], target.Content[i+1])
	}
	target.Content = newContent
}

func mergeMappingNodes(dst, src *yaml.Node) {
	for i := 0; i < len(src.Content); i += 2 {
		srcKey := src.Content[i]
		srcVal := src.Content[i+1]

		foundIdx := -1
		for j := 0; j < len(dst.Content); j += 2 {
			if dst.Content[j].Value == srcKey.Value {
				foundIdx = j + 1
				break
			}
		}

		if foundIdx == -1 {
			// Key does not exist, append
			dst.Content = append(dst.Content, cloneNode(srcKey), cloneNode(srcVal))
		} else {
			dstVal := dst.Content[foundIdx]
			if dstVal.Kind == yaml.MappingNode && srcVal.Kind == yaml.MappingNode {
				mergeMappingNodes(dstVal, srcVal)
			} else {
				dst.Content[foundIdx] = cloneNode(srcVal)
			}
		}
	}
}

func cloneNode(n *yaml.Node) *yaml.Node {
	if n == nil {
		return nil
	}
	cp := *n
	if len(n.Content) > 0 {
		cp.Content = make([]*yaml.Node, len(n.Content))
		for i, c := range n.Content {
			cp.Content[i] = cloneNode(c)
		}
	}
	return &cp
}
