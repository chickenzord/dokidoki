package config

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"golang.org/x/crypto/bcrypt"
)

const (
	DefaultBind             = "0.0.0.0"
	DefaultPort             = 8080
	DefaultStacksDir        = "/opt/stacks"
	DefaultPoliciesDir      = "/opt/stacks/.dokidoki/policies"
	DefaultDockerComposeBin = "docker-compose"
	DefaultComposeMode      = "auto"
	DefaultComposeVersion   = "auto"
	DefaultNodeName         = "dokidoki-node"
	DefaultLogLevel         = "info"
	DefaultLogFormat        = "text"
)

// Config holds runtime configuration settings.
type Config struct {
	Bind             string
	Port             int
	StacksDir        string
	PoliciesDir      string
	DockerHost       string
	DockerComposeBin string
	ComposeMode      string
	ComposeVersion   string
	ComposeCacheDir  string
	NodeID           string
	NodeName         string
	AdvertiseAddrs   []string
	Peers            []string
	ClusterToken     string
	PasswordHash     string
	AllowedOrigins   []string
	EnableMDNS       bool
	ReadOnly         bool
	LogLevel         string
	LogFormat        string
}

// Addr returns the host:port string for binding the HTTP server.
func (c *Config) Addr() string {
	return fmt.Sprintf("%s:%d", c.Bind, c.Port)
}

// DefaultConfig returns a new Config with standard default values.
func DefaultConfig() *Config {
	nodeName, err := os.Hostname()
	if err != nil || strings.TrimSpace(nodeName) == "" {
		nodeName = DefaultNodeName
	}

	return &Config{
		Bind:             DefaultBind,
		Port:             DefaultPort,
		StacksDir:        DefaultStacksDir,
		PoliciesDir:      filepath.Join(DefaultStacksDir, ".dokidoki", "policies"),
		DockerComposeBin: DefaultDockerComposeBin,
		ComposeMode:      DefaultComposeMode,
		ComposeVersion:   DefaultComposeVersion,
		ComposeCacheDir:  filepath.Join(DefaultStacksDir, ".dokidoki", "bin"),
		NodeName:         nodeName,
		EnableMDNS:       true,
		LogLevel:         DefaultLogLevel,
		LogFormat:        DefaultLogFormat,
	}
}

// Load loads configuration from environment variables and os.Args.
// Precedence: CLI Flags > Environment Variables > Defaults.
func Load() (*Config, error) {
	return LoadFrom(os.Args[1:], os.Environ())
}

// LoadFrom parses configuration from the provided args and environment variables.
func LoadFrom(args []string, environ []string) (*Config, error) {
	cfg := DefaultConfig()

	// Parse environment variables
	envMap := make(map[string]string, len(environ))
	for _, env := range environ {
		for i := 0; i < len(env); i++ {
			if env[i] == '=' {
				envMap[env[:i]] = env[i+1:]
				break
			}
		}
	}

	if val, ok := envMap["DOKIDOKI_BIND"]; ok && val != "" {
		cfg.Bind = val
	}
	if val, ok := envMap["DOKIDOKI_PORT"]; ok && val != "" {
		port, err := strconv.Atoi(val)
		if err != nil {
			return nil, fmt.Errorf("invalid DOKIDOKI_PORT %q: %w", val, err)
		}
		cfg.Port = port
	}
	if val, ok := envMap["DOKIDOKI_STACKS_DIR"]; ok && val != "" {
		cfg.StacksDir = val
		cfg.ComposeCacheDir = filepath.Join(cfg.StacksDir, ".dokidoki", "bin")
		cfg.PoliciesDir = filepath.Join(cfg.StacksDir, ".dokidoki", "policies")
	}
	if val, ok := envMap["DOKIDOKI_POLICIES_DIR"]; ok && strings.TrimSpace(val) != "" {
		cfg.PoliciesDir = strings.TrimSpace(val)
	}

	// Load auth.json if present
	authPath := AuthFilePath(cfg.StacksDir)
	if authCfg, err := LoadAuthConfig(authPath); err == nil && authCfg != nil {
		if authCfg.ClusterToken != "" {
			cfg.ClusterToken = authCfg.ClusterToken
		}
		if authCfg.AdminPasswordHash != "" {
			cfg.PasswordHash = authCfg.AdminPasswordHash
		}
	} else if err != nil && !IsNotExist(err) {
		// If auth file exists but cannot be loaded safely (e.g. insecure permissions that couldn't be fixed)
		return nil, fmt.Errorf("failed to load auth config: %w", err)
	}
	if val, ok := envMap["DOCKER_HOST"]; ok && val != "" {
		cfg.DockerHost = val
	}
	if val, ok := envMap["DOKIDOKI_DOCKER_COMPOSE_BIN"]; ok && strings.TrimSpace(val) != "" {
		cfg.DockerComposeBin = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_COMPOSE_MODE"]; ok && strings.TrimSpace(val) != "" {
		cfg.ComposeMode = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_COMPOSE_VERSION"]; ok && strings.TrimSpace(val) != "" {
		cfg.ComposeVersion = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_COMPOSE_CACHE_DIR"]; ok && strings.TrimSpace(val) != "" {
		cfg.ComposeCacheDir = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_NODE_ID"]; ok && val != "" {
		cfg.NodeID = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_NODE_NAME"]; ok && val != "" {
		cfg.NodeName = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_ADVERTISE_ADDR"]; ok {
		cfg.AdvertiseAddrs = parseCommaSeparated(val)
	}
	if val, ok := envMap["DOKIDOKI_PEERS"]; ok {
		cfg.Peers = parseCommaSeparated(val)
	}
	if val, ok := envMap["DOKIDOKI_CLUSTER_TOKEN"]; ok {
		cfg.ClusterToken = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_PASSWORD"]; ok && val != "" {
		hash, err := bcrypt.GenerateFromPassword([]byte(val), bcrypt.DefaultCost)
		if err != nil {
			return nil, fmt.Errorf("failed to hash DOKIDOKI_PASSWORD: %w", err)
		}
		cfg.PasswordHash = string(hash)
	}
	if val, ok := envMap["DOKIDOKI_PASSWORD_HASH"]; ok && strings.TrimSpace(val) != "" {
		cfg.PasswordHash = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_ALLOWED_ORIGINS"]; ok {
		cfg.AllowedOrigins = parseCommaSeparated(val)
	}
	if val, ok := envMap["DOKIDOKI_ENABLE_MDNS"]; ok && strings.TrimSpace(val) != "" {
		enableMDNS, err := strconv.ParseBool(strings.TrimSpace(val))
		if err != nil {
			return nil, fmt.Errorf("invalid DOKIDOKI_ENABLE_MDNS %q: %w", val, err)
		}
		cfg.EnableMDNS = enableMDNS
	}
	if val, ok := envMap["DOKIDOKI_READ_ONLY"]; ok && strings.TrimSpace(val) != "" {
		readOnly, err := strconv.ParseBool(strings.TrimSpace(val))
		if err != nil {
			return nil, fmt.Errorf("invalid DOKIDOKI_READ_ONLY %q: %w", val, err)
		}
		cfg.ReadOnly = readOnly
	}
	if val, ok := envMap["DOKIDOKI_LOG_LEVEL"]; ok && strings.TrimSpace(val) != "" {
		cfg.LogLevel = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_LOG_FORMAT"]; ok && strings.TrimSpace(val) != "" {
		cfg.LogFormat = strings.TrimSpace(val)
	}
	if val, ok := envMap["DOKIDOKI_VERBOSE"]; ok && strings.TrimSpace(val) != "" {
		if v, err := strconv.ParseBool(strings.TrimSpace(val)); err == nil && v {
			cfg.LogLevel = "debug"
		}
	}
	if val, ok := envMap["DOKIDOKI_DEBUG"]; ok && strings.TrimSpace(val) != "" {
		if v, err := strconv.ParseBool(strings.TrimSpace(val)); err == nil && v {
			cfg.LogLevel = "debug"
		}
	}

	// CLI flags override environment variables and defaults
	fs := flag.NewFlagSet("dokidoki", flag.ContinueOnError)
	fs.StringVar(&cfg.Bind, "bind", cfg.Bind, "Address to bind HTTP server to")
	fs.IntVar(&cfg.Port, "port", cfg.Port, "Port to listen on")
	fs.StringVar(&cfg.StacksDir, "stacks-dir", cfg.StacksDir, "Directory containing stack definitions")
	fs.StringVar(&cfg.PoliciesDir, "policies-dir", cfg.PoliciesDir, "Directory containing policy rules")
	fs.StringVar(&cfg.DockerHost, "docker-host", cfg.DockerHost, "Docker daemon host URL")
	fs.StringVar(&cfg.DockerComposeBin, "docker-compose-bin", cfg.DockerComposeBin, "Docker compose binary or command")
	fs.StringVar(&cfg.ComposeMode, "compose-mode", cfg.ComposeMode, "Compose binary resolution mode (auto, bundled, pinned)")
	fs.StringVar(&cfg.ComposeVersion, "compose-version", cfg.ComposeVersion, "Compose version (auto or specific version)")
	fs.StringVar(&cfg.ComposeCacheDir, "compose-cache-dir", cfg.ComposeCacheDir, "Directory to cache downloaded compose binaries")
	fs.StringVar(&cfg.NodeID, "node-id", cfg.NodeID, "Node unique ID")
	fs.StringVar(&cfg.NodeName, "node-name", cfg.NodeName, "Node human-readable name")

	var advertiseAddrFlag string
	var peersFlag string
	var allowedOriginsFlag string
	var verboseFlag bool
	var debugFlag bool
	fs.StringVar(&advertiseAddrFlag, "advertise-addr", strings.Join(cfg.AdvertiseAddrs, ","), "Comma-separated advertised addresses")
	fs.StringVar(&peersFlag, "peers", strings.Join(cfg.Peers, ","), "Comma-separated seed peers")
	fs.StringVar(&allowedOriginsFlag, "allowed-origins", strings.Join(cfg.AllowedOrigins, ","), "Comma-separated allowed CORS origins")
	fs.StringVar(&cfg.ClusterToken, "cluster-token", cfg.ClusterToken, "Cluster security authentication token")
	fs.BoolVar(&cfg.EnableMDNS, "enable-mdns", cfg.EnableMDNS, "Enable LAN mDNS discovery")
	fs.BoolVar(&cfg.ReadOnly, "read-only", cfg.ReadOnly, "Enable read-only mode to prevent state changes")
	fs.StringVar(&cfg.LogLevel, "log-level", cfg.LogLevel, "Logging verbosity level (debug, info, warn, error)")
	fs.StringVar(&cfg.LogFormat, "log-format", cfg.LogFormat, "Log output format (text, json)")
	fs.BoolVar(&verboseFlag, "verbose", false, "Enable verbose/debug logging")
	fs.BoolVar(&verboseFlag, "v", false, "Enable verbose/debug logging (shorthand)")
	fs.BoolVar(&debugFlag, "debug", false, "Enable debug logging")

	if err := fs.Parse(args); err != nil {
		return nil, err
	}

	if verboseFlag || debugFlag {
		cfg.LogLevel = "debug"
	}

	fs.Visit(func(f *flag.Flag) {
		switch f.Name {
		case "advertise-addr":
			cfg.AdvertiseAddrs = parseCommaSeparated(advertiseAddrFlag)
		case "peers":
			cfg.Peers = parseCommaSeparated(peersFlag)
		case "allowed-origins":
			cfg.AllowedOrigins = parseCommaSeparated(allowedOriginsFlag)
		}
	})

	return cfg, nil
}

func parseCommaSeparated(val string) []string {
	parts := strings.Split(val, ",")
	var res []string
	for _, p := range parts {
		trimmed := strings.TrimSpace(p)
		if trimmed != "" {
			res = append(res, trimmed)
		}
	}
	return res
}
