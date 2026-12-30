package server

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/store"
)

// Backups lets programs download what a user can see as JSON, with a token that
// the user makes. export returns it for a token. It's for apps whose database
// has the table backup_tokens.
func (s *Server) Backups(export func(ctx context.Context, token string) (any, error)) {
	s.Mux.HandleFunc("GET /api/backup", s.WithBackupToken(func(w http.ResponseWriter, r *http.Request, token string) error {
		out, err := export(r.Context(), token)
		if err != nil {
			return err
		}
		WriteJSON(w, http.StatusOK, out)
		return nil
	}))
	s.Mux.HandleFunc("GET /api/backup/tokens", s.SignedIn(s.listBackupTokens))
	s.Mux.HandleFunc("POST /api/backup/tokens", s.SignedIn(s.createBackupToken))
	s.Mux.HandleFunc("DELETE /api/backup/tokens/{id}", s.SignedIn(s.removeBackupToken))
}

// WithBackupToken only lets a request through that has one.
func (s *Server) WithBackupToken(h func(w http.ResponseWriter, r *http.Request, token string) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		scheme, token, _ := strings.Cut(r.Header.Get("Authorization"), " ")
		token = strings.TrimSpace(token)
		err := store.ErrNotFound
		if strings.EqualFold(scheme, "Bearer") {
			_, err = s.store.BackupUser(r.Context(), token)
		}
		if errors.Is(err, store.ErrNotFound) {
			w.Header().Set("WWW-Authenticate", "Bearer")
			WriteJSON(w, http.StatusUnauthorized, Error{"unknown backup token"})
			return
		}
		if err == nil {
			err = h(w, r, token)
		}
		if err != nil {
			WriteError(w, err)
		}
	}
}

func (s *Server) listBackupTokens(w http.ResponseWriter, r *http.Request, session auth.Session) error {
	out, err := s.store.BackupTokens(r.Context(), session.User.ID)
	if err != nil {
		return err
	}
	WriteJSON(w, http.StatusOK, out)
	return nil
}

func (s *Server) createBackupToken(w http.ResponseWriter, r *http.Request, session auth.Session) error {
	token, err := s.store.CreateBackupToken(r.Context(), session.User.ID)
	if err != nil {
		return err
	}
	WriteJSON(w, http.StatusCreated, map[string]string{"token": token})
	return nil
}

func (s *Server) removeBackupToken(w http.ResponseWriter, r *http.Request, session auth.Session) error {
	if err := s.store.RemoveBackupToken(r.Context(), session.User.ID, r.PathValue("id")); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
