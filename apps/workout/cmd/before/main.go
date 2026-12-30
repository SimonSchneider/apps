//go:build !js

// Command before is the app that came before this one, for the tests that start
// in it. It was the whole backend in one binary: it serves the web app
// (compiled in), signs people in with a passkey or through an OpenID Connect
// provider, and keeps each person's records in a SQLite file so their devices
// stay in step. main_js.go runs the same on Cloudflare.
//
// Configuration is by environment variable:
//
//	WORKOUT_URL                 public address, e.g. https://workout.example.com (required)
//	WORKOUT_OIDC_ISSUER         the provider's issuer URL (required without passkeys)
//	WORKOUT_OIDC_CLIENT_ID      (required without passkeys)
//	WORKOUT_OIDC_CLIENT_SECRET  leave empty for a public client (PKCE only)
//	WORKOUT_PASSKEYS            "on" to let people sign in with a passkey
//	WORKOUT_SIGNUP              who can create an account with a passkey: "open" for anyone (default), or "invite"
//	WORKOUT_ADDR                listen address, default :8080
//	WORKOUT_DB                  database file, default workout.db
//
// The secret can also be in a file, named by WORKOUT_OIDC_CLIENT_SECRET_FILE.
//
// "workout backup FILE" writes a snapshot of WORKOUT_DB to FILE instead, also
// while a server is running on it. It needs none of the other variables.
//
// "workout recover NAME" makes a link that lets someone who lost their passkeys
// add a new one. It needs the same variables as the server.
//
// Register <WORKOUT_URL>/auth/callback as the redirect URI at the provider.
package main

import (
	"context"
	"log/slog"
	"net/http"

	workout "github.com/simonschneider/apps/apps/workout"
	"github.com/simonschneider/apps/internal/platform/command"
	platform "github.com/simonschneider/apps/internal/platform/config"
)

func main() {
	command.Main(command.App{Env: env, Start: start, Recover: recoverAccount, Backup: backupDB})
}

func start(context.Context) (platform.Config, http.Handler, func(), error) {
	a, shared, err := openApp(env.DatabasePath())
	if err != nil {
		return shared, nil, nil, err
	}
	return shared, a.handler(workout.Web), func() {
		if err := a.db.Close(); err != nil {
			slog.Error("close the database", "err", err)
		}
	}, nil
}

func recoverAccount(ctx context.Context, who string) (string, error) {
	a, _, err := openApp(env.DatabasePath())
	if err != nil {
		return "", err
	}
	defer a.db.Close()
	return a.recover(ctx, who)
}
