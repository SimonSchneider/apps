// Package server is the HTTP interface: the JSON API, live updates and the
// web app's files.
package server

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/simonschneider/apps/apps/butterbean/internal/auth"
	"github.com/simonschneider/apps/apps/butterbean/internal/mcp"
	"github.com/simonschneider/apps/apps/butterbean/internal/offers"
	"github.com/simonschneider/apps/apps/butterbean/internal/store"
	"github.com/simonschneider/apps/apps/butterbean/internal/webimport"
	signin "github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/server"
	platform "github.com/simonschneider/apps/internal/platform/store"
)

const (
	maxPhoto = 3 << 20 // devices make photos much smaller than this
)

// Server handles all requests.
type Server struct {
	*server.Server
	store  *store.Store
	auth   *auth.Auth
	offers *offers.Service
	web    *webimport.Importer
}

// New builds the handler. Live update connections end when done is cancelled,
// so that they don't hold up a shutdown.
func New(done context.Context, st *store.Store, a *auth.Auth, of *offers.Service, publicURL *url.URL, webApp fs.FS) (http.Handler, error) {
	s := &Server{Server: server.New(done, st.Store, a.Auth), store: st, auth: a, offers: of, web: webimport.New()}
	a.RegisterAgents(s.Mux)
	for route, h := range map[string]server.Handler{
		"GET /api/photos/{id}":                             s.photo,
		"PUT /api/photos/{id}":                             s.addPhoto,
		"POST /api/import":                                 s.importRecipe,
		"POST /api/import/photo":                           s.importPhoto,
		"GET /api/chains/{chain}/branches":                 s.branches,
		"GET /api/chains/{chain}/branches/{branch}/offers": s.branchOffers,
		"GET /api/prices":                                  s.prices,
		"GET /api/agents":                                  s.listAgents,
		"DELETE /api/agents/{id}":                          s.removeAgent,
		"GET /api/agents/request":                          s.agentRequest,
		"POST /api/agents/request":                         s.allowAgent,
	} {
		s.Mux.HandleFunc(route, s.SignedIn(h))
	}
	// A program that backs up gets the export first, and then each photo that it
	// doesn't have yet. Photos never change, and asking for them one by one keeps
	// every answer small. docs/architecture.md says how to make an export file.
	s.Backups(func(ctx context.Context, token string) (any, error) { return st.Export(ctx, token) })
	s.Mux.HandleFunc("GET /api/backup/photos/{id}", s.WithBackupToken(func(w http.ResponseWriter, r *http.Request, _ string) error {
		return s.photo(w, r, signin.Session{})
	}))
	recipes := mcp.ForRecipes(st, s.Notify)
	s.Mux.HandleFunc(auth.AgentPath, func(w http.ResponseWriter, r *http.Request) {
		if user, ok := a.AgentUser(w, r); ok {
			w.Header().Set("Cache-Control", "no-store")
			recipes.Serve(w, r, user)
		}
	})
	return s.Handler(publicURL, webApp, "img-src 'self' data: blob: "+strings.Join(offers.ImageSources, " "))
}

func (s *Server) photo(w http.ResponseWriter, r *http.Request, _ signin.Session) error {
	p, err := s.store.Photo(r.Context(), r.PathValue("id"))
	if err != nil {
		return err
	}
	writePhoto(w, p)
	return nil
}

func (s *Server) addPhoto(w http.ResponseWriter, r *http.Request, _ signin.Session) error {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPhoto))
	if err != nil {
		return fmt.Errorf("%w: %v", platform.ErrInvalid, err)
	}
	p := store.Photo{Type: webimport.PhotoType(data), Data: data}
	if p.Type == "" {
		return fmt.Errorf("%w: not a photo", platform.ErrInvalid)
	}
	affected, err := s.store.AddPhoto(r.Context(), r.PathValue("id"), p)
	if err != nil {
		return err
	}
	s.Notify(affected)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func writePhoto(w http.ResponseWriter, p store.Photo) {
	w.Header().Set("Content-Type", p.Type)
	w.Header().Set("Content-Length", strconv.Itoa(len(p.Data)))
	w.Write(p.Data)
}

type importRequest struct {
	URL string `json:"url"`
}

// importRecipe reads a recipe from a website. It saves nothing: the web app
// does that, like with every other recipe.
func (s *Server) importRecipe(w http.ResponseWriter, r *http.Request, _ signin.Session) error {
	var req importRequest
	if err := server.ReadJSON(w, r, &req); err != nil {
		return err
	}
	recipe, err := s.web.Import(r.Context(), req.URL)
	if err != nil {
		return importFailed(w, err)
	}
	server.WriteJSON(w, http.StatusOK, recipe)
	return nil
}

// importPhoto passes on a photo from a website, which the browser wouldn't let
// the web app read. The app makes it smaller and then adds it like any other.
func (s *Server) importPhoto(w http.ResponseWriter, r *http.Request, _ signin.Session) error {
	var req importRequest
	if err := server.ReadJSON(w, r, &req); err != nil {
		return err
	}
	data, contentType, err := s.web.Photo(r.Context(), req.URL)
	if err != nil {
		return importFailed(w, err)
	}
	writePhoto(w, store.Photo{Type: contentType, Data: data})
	return nil
}

func importFailed(w http.ResponseWriter, err error) error {
	for _, expected := range []error{webimport.ErrAddress, webimport.ErrUnreachable, webimport.ErrRefused, webimport.ErrNoRecipe, webimport.ErrNoPhoto} {
		if errors.Is(err, expected) {
			server.WriteJSON(w, http.StatusUnprocessableEntity, server.Error{Message: err.Error()})
			return nil
		}
	}
	return err
}

func (s *Server) branches(w http.ResponseWriter, r *http.Request, _ signin.Session) error {
	out, err := s.offers.Branches(r.Context(), r.PathValue("chain"))
	if err != nil {
		return err
	}
	server.WriteJSON(w, http.StatusOK, out)
	return nil
}

func (s *Server) branchOffers(w http.ResponseWriter, r *http.Request, _ signin.Session) error {
	out, err := s.offers.Offers(r.Context(), r.PathValue("chain"), r.PathValue("branch"))
	if err != nil {
		return err
	}
	server.WriteJSON(w, http.StatusOK, out)
	return nil
}

// prices answers for up to 100 names, given as ?name=…&name=…
func (s *Server) prices(w http.ResponseWriter, r *http.Request, _ signin.Session) error {
	names := r.URL.Query()["name"]
	if len(names) > 100 {
		return fmt.Errorf("%w: too many names", platform.ErrInvalid)
	}
	out, err := s.offers.Prices(r.Context(), names)
	if err != nil {
		return err
	}
	server.WriteJSON(w, http.StatusOK, out)
	return nil
}

func (s *Server) listAgents(w http.ResponseWriter, r *http.Request, session signin.Session) error {
	out, err := s.store.Agents(r.Context(), session.User.ID)
	if err != nil {
		return err
	}
	server.WriteJSON(w, http.StatusOK, out)
	return nil
}

func (s *Server) removeAgent(w http.ResponseWriter, r *http.Request, session signin.Session) error {
	if err := s.store.RemoveAgent(r.Context(), session.User.ID, r.PathValue("id")); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// agentRequest tells the user who wants to get into their recipes. The query is
// that of the address where the agent sent them.
func (s *Server) agentRequest(w http.ResponseWriter, r *http.Request, session signin.Session) error {
	req, err := s.auth.ReadAgentRequest(r.URL.Query())
	if err != nil {
		return err
	}
	server.WriteJSON(w, http.StatusOK, struct {
		auth.AgentRequest
		User string `json:"user"`
	}{req, session.User.Name})
	return nil
}

func (s *Server) allowAgent(w http.ResponseWriter, r *http.Request, session signin.Session) error {
	req, err := s.auth.ReadAgentRequest(r.URL.Query())
	if err != nil {
		return err
	}
	to, err := s.auth.AllowAgent(r, req, session.User.ID)
	if err != nil {
		return err
	}
	server.WriteJSON(w, http.StatusOK, map[string]string{"redirect": to})
	return nil
}
