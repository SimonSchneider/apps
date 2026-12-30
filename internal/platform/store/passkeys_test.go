package store_test

import (
	"testing"
	"time"

	platform "github.com/simonschneider/apps/internal/platform/store"
)

func TestPasskeyChallengesAndLinksExpire(t *testing.T) {
	f := newFixture(t)
	anna := f.User("anna")
	now := time.Now()
	f.Now = func() time.Time { return now }

	challenge, _, err := f.CreateChallenge(f.Context(), platform.Challenge{Purpose: platform.ForMyself, User: platform.User{ID: anna.User}})
	f.Must(err)
	signIn, _, err := f.CreateChallenge(f.Context(), platform.Challenge{Purpose: platform.SignIn})
	f.Must(err)
	now = now.Add(platform.ChallengeTTL)
	_, err = f.AddPasskey(f.Context(), challenge, anna.User, platform.Passkey{ID: "key", PublicKey: []byte{1}}, time.Hour)
	f.WantErr(err, platform.ErrNotFound)
	_, err = f.TakeSignIn(f.Context(), signIn, "key")
	f.WantErr(err, platform.ErrNotFound)

	token, err := f.CreatePasskeyLink(f.Context(), anna.User, time.Minute)
	f.Must(err)
	u, err := f.PasskeyLink(f.Context(), token)
	f.Must(err)
	if u.ID != anna.User {
		t.Errorf("got %+v", u)
	}
	now = now.Add(time.Minute)
	_, err = f.PasskeyLink(f.Context(), token)
	f.WantErr(err, platform.ErrNotFound)
}

func TestPasskeyChallengesAreForOnePurpose(t *testing.T) {
	f := newFixture(t)
	f.User("anna")
	signIn, _, err := f.CreateChallenge(f.Context(), platform.Challenge{Purpose: platform.SignIn})
	f.Must(err)
	// Signing in has no user, and neither does a device that's signed out.
	_, err = f.AddPasskey(f.Context(), signIn, "", platform.Passkey{ID: "key", PublicKey: []byte{1}}, time.Hour)
	f.WantErr(err, platform.ErrNotFound)
}

func TestFindUsers(t *testing.T) {
	f := newFixture(t)
	anna := f.User("Anna")
	f.User("Bert")
	for _, who := range []string{"anna", "ANNA@example.com", anna.User} {
		got, err := f.FindUsers(f.Context(), who)
		f.Must(err)
		if len(got) != 1 || got[0].ID != anna.User {
			t.Errorf("%s: got %+v", who, got)
		}
	}
}
