package server

import (
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/simonschneider/apps/apps/chores/internal/store"
	"github.com/simonschneider/apps/internal/platform/auth"
	"github.com/simonschneider/apps/internal/platform/server"
)

// calendars has the routes for links that a calendar app subscribes to.
func calendars(s *server.Server, st *store.Store) {
	s.Mux.HandleFunc("GET /api/lists/{list}/calendars", s.SignedIn(func(w http.ResponseWriter, r *http.Request, session auth.Session) error {
		links, err := st.Calendars(r.Context(), session.User.ID, r.PathValue("list"))
		if err != nil {
			return err
		}
		server.WriteJSON(w, http.StatusOK, links)
		return nil
	}))
	s.Mux.HandleFunc("POST /api/lists/{list}/calendars", s.SignedIn(func(w http.ResponseWriter, r *http.Request, session auth.Session) error {
		token, err := st.CreateCalendar(r.Context(), session.User.ID, r.PathValue("list"))
		if err != nil {
			return err
		}
		server.WriteJSON(w, http.StatusCreated, map[string]string{"token": token})
		return nil
	}))
	s.Mux.HandleFunc("DELETE /api/lists/{list}/calendars/{id}", s.SignedIn(func(w http.ResponseWriter, r *http.Request, session auth.Session) error {
		if err := st.RemoveCalendar(r.Context(), session.User.ID, r.PathValue("list"), r.PathValue("id")); err != nil {
			return err
		}
		w.WriteHeader(http.StatusNoContent)
		return nil
	}))
	// The token is in the address, as calendar apps can't send it otherwise.
	s.Mux.HandleFunc("GET /api/calendar/{token}/chores.ics", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		c, err := st.Calendar(r.Context(), r.PathValue("token"))
		if err != nil {
			server.WriteError(w, err)
			return
		}
		w.Header().Set("Content-Type", "text/calendar; charset=utf-8")
		io.WriteString(w, ics(c, st.Now().UTC()))
	})
}

// ics writes an all-day event for each chore. What's overdue is today. That is
// today in UTC, so shortly after midnight in Europe it can still be yesterday,
// until the calendar asks the next time.
func ics(c store.Calendar, now time.Time) string {
	var b strings.Builder
	line := func(name, value string) { b.WriteString(fold(name+":"+value) + "\r\n") }
	line("BEGIN", "VCALENDAR")
	line("VERSION", "2.0")
	line("PRODID", "-//Chores//EN")
	line("X-WR-CALNAME", escape(c.Name))
	line("REFRESH-INTERVAL;VALUE=DURATION", "PT1H")
	line("X-PUBLISHED-TTL", "PT1H")
	for _, chore := range c.Chores {
		day, err := time.Parse(time.DateOnly, max(chore.Due, now.Format(time.DateOnly)))
		if err != nil {
			continue
		}
		line("BEGIN", "VEVENT")
		line("UID", chore.ID+"@chores")
		line("DTSTAMP", now.Format("20060102T150405Z"))
		line("DTSTART;VALUE=DATE", day.Format("20060102"))
		line("DTEND;VALUE=DATE", day.AddDate(0, 0, 1).Format("20060102"))
		line("SUMMARY", escape(chore.Name))
		if chore.Link != "" {
			line("DESCRIPTION", escape(chore.Link))
		}
		line("TRANSP", "TRANSPARENT") // it doesn't make anyone busy
		line("END", "VEVENT")
	}
	line("END", "VCALENDAR")
	return b.String()
}

var escaper = strings.NewReplacer(`\`, `\\`, ";", `\;`, ",", `\,`, "\r\n", `\n`, "\n", `\n`, "\r", `\n`)

func escape(s string) string { return escaper.Replace(s) }

// fold breaks a line into parts of at most 75 bytes, as the format wants,
// without breaking a character.
func fold(s string) string {
	var b strings.Builder
	length := 0
	for _, r := range s {
		if length+utf8.RuneLen(r) > 75 {
			fmt.Fprint(&b, "\r\n ")
			length = 1
		}
		b.WriteRune(r)
		length += utf8.RuneLen(r)
	}
	return b.String()
}
