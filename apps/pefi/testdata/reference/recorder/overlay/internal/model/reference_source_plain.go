package model

// This file is part of the pefi reference recorder, not of pefigo. It is the plain entry point: it
// works out a case's expect from the stored rows as plain data, with no database, no network and no
// cache. It reuses pefigo's own functions for every calculation. What it writes again is only what the
// Service methods do around them: reading the rows in each query's order and passing them on. Each
// method here names the Service method it stands for.
//
// pefigo's functions read the clock in three places (Salary.CurrentAmount and CurrentSegment,
// Bill.currentBillAmount, swe.Client.NetSalaryCalculator), so PlainExpect sets the recorder's fixed
// clock to the case's today.

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"strings"

	"github.com/SimonSchneider/goslu/clock"
	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo/internal/pdb"
	"github.com/SimonSchneider/pefigo/pkg/finance"
	"github.com/SimonSchneider/pefigo/pkg/swe"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
)

// PlainExpect works out the expect of a case from its export, its given and its today alone. Tax
// tables that given names by a file are read with readRef.
func PlainExpect(ctx context.Context, export Export, given RefGiven, today date.Date, isUncertain bool, readRef func(name string) ([][4]float64, error)) (RefExpect, error) {
	src, err := newPlainRefSource(export, given, readRef)
	if err != nil {
		return RefExpect{}, err
	}
	if err := clock.Set(today.String()); err != nil {
		return RefExpect{}, err
	}
	return buildRefExpect(ctx, src, today, given, refOptions{uncertain: isUncertain}), nil
}

// plainRefSource gives the reference what pefigo works out from plain rows.
type plainRefSource struct {
	eventRows       []pdb.Event // by date, name, id (ListEvents)
	stored          storedEntries
	snapshots       []pdb.AccountSnapshot          // by account, date (ListSnapshots)
	accountTypes    []pdb.AccountType              // by name, id (ListAccountTypes)
	categories      []pdb.TransferTemplateCategory // by name, id (ListTransferTemplateCategories)
	sweParams       []pdb.SweYearlyParam           // by valid_from, id (ListSweYearlyParams)
	billAccountRows []pdb.BillAccount              // by name, id (ListBillAccounts)
	settings        []pdb.AppSetting               // by key (ListSettings)
	specialDates    []pdb.SpecialDate              // by date, name, id (GetSpecialDates)
	rates           map[[2]string]RefRate
	// storedErr is why Service.loadStoredEntries fails, or nil.
	storedErr error
	// taxed is a Service with nothing but its tax data, for Service.segment, which reads nothing else.
	taxed *Service
}

// plainTable reads the rows of table from an export into sqlc's row type T. A column's name is its
// field's name in snake case.
func plainTable[T any](export Export, table string) ([]T, error) {
	rows, ok := export.Tables[table]
	if !ok {
		return nil, fmt.Errorf("the export has no table %s", table)
	}
	out := make([]T, len(rows))
	typ := reflect.TypeFor[T]()
	for i, row := range rows {
		if len(row) != typ.NumField() {
			return nil, fmt.Errorf("a row of %s has %d columns, not %d", table, len(row), typ.NumField())
		}
		v := reflect.ValueOf(&out[i]).Elem()
		for j := range typ.NumField() {
			column := snakeCase(typ.Field(j).Name)
			value, ok := row[column]
			if !ok {
				return nil, fmt.Errorf("a row of %s has no column %s", table, column)
			}
			if err := setPlain(v.Field(j), value); err != nil {
				return nil, fmt.Errorf("%s.%s: %w", table, column, err)
			}
		}
	}
	return out, nil
}

func snakeCase(field string) string {
	var b strings.Builder
	for i, r := range field {
		if upper := r >= 'A' && r <= 'Z'; upper {
			if i > 0 && field[i-1] >= 'a' && field[i-1] <= 'z' {
				b.WriteByte('_')
			}
			r += 'a' - 'A'
		}
		b.WriteRune(r)
	}
	return b.String()
}

// setPlain sets field to value, which is as a database row or as JSON holds it: a whole number may be
// an int64 or a float64, and a boolean a bool or a number.
func setPlain(field reflect.Value, value any) error {
	if field.Kind() == reflect.Pointer {
		if value == nil {
			return nil
		}
		field.Set(reflect.New(field.Type().Elem()))
		field = field.Elem()
	}
	switch field.Kind() {
	case reflect.String:
		if s, ok := value.(string); ok {
			field.SetString(s)
			return nil
		}
	case reflect.Int64:
		switch n := value.(type) {
		case int64:
			field.SetInt(n)
			return nil
		case float64:
			if n == float64(int64(n)) {
				field.SetInt(int64(n))
				return nil
			}
		case bool:
			if n {
				field.SetInt(1)
			}
			return nil
		}
	case reflect.Float64:
		switch n := value.(type) {
		case int64:
			field.SetFloat(float64(n))
			return nil
		case float64:
			field.SetFloat(n)
			return nil
		}
	case reflect.Bool:
		switch n := value.(type) {
		case bool:
			field.SetBool(n)
			return nil
		case int64:
			field.SetBool(n != 0)
			return nil
		case float64:
			field.SetBool(n != 0)
			return nil
		}
	}
	return fmt.Errorf("%v (%T) is not a %s", value, value, field.Type())
}

// ordered is rows in the order of an SQL query that orders by the keys compare compares: rows that
// are equal in them stay in the order they are stored in, which is what SQLite gave.
func ordered[T any](rows []T, compare func(a, b T) int) []T {
	slices.SortStableFunc(rows, compare)
	return rows
}

func newPlainRefSource(export Export, given RefGiven, readRef func(name string) ([][4]float64, error)) (*plainRefSource, error) {
	p := &plainRefSource{rates: make(map[[2]string]RefRate)}
	var err error
	load := func(read func() error) {
		if err == nil {
			err = read()
		}
	}
	st := &p.stored
	load(func() (e error) { st.accounts, e = plainTable[pdb.Account](export, "account"); return })
	load(func() (e error) { st.growthModels, e = plainTable[pdb.GrowthModel](export, "growth_model"); return })
	load(func() (e error) {
		st.transferTemplates, e = plainTable[pdb.TransferTemplate](export, "transfer_template")
		return
	})
	load(func() (e error) {
		st.transferTemplateEnds, e = plainTable[pdb.TransferTemplateEnd](export, "transfer_template_end")
		return
	})
	load(func() (e error) { st.salaries, e = plainTable[pdb.Salary](export, "salary"); return })
	load(func() (e error) { st.salaryAmounts, e = plainTable[pdb.SalaryAmount](export, "salary_amount"); return })
	load(func() (e error) {
		st.salaryAdjustments, e = plainTable[pdb.SalaryAdjustment](export, "salary_adjustment")
		return
	})
	load(func() (e error) {
		st.partialParentalLeaves, e = plainTable[pdb.PartialParentalLeave](export, "partial_parental_leave")
		return
	})
	load(func() (e error) {
		st.fullParentalLeaves, e = plainTable[pdb.FullParentalLeave](export, "full_parental_leave")
		return
	})
	load(func() (e error) { st.salaryEnds, e = plainTable[pdb.SalaryEnd](export, "salary_end"); return })
	load(func() (e error) { st.bills, e = plainTable[pdb.Bill](export, "bill"); return })
	load(func() (e error) { st.billAmounts, e = plainTable[pdb.BillAmount](export, "bill_amount"); return })
	load(func() (e error) { st.billEnds, e = plainTable[pdb.BillEnd](export, "bill_end"); return })
	load(func() (e error) {
		st.startupShareAccounts, e = plainTable[pdb.StartupShareAccount](export, "startup_share_account")
		return
	})
	load(func() (e error) {
		st.investmentRounds, e = plainTable[pdb.InvestmentRound](export, "investment_round")
		return
	})
	load(func() (e error) { st.shareChanges, e = plainTable[pdb.ShareChange](export, "share_change"); return })
	load(func() (e error) {
		st.startupShareOptions, e = plainTable[pdb.StartupShareOption](export, "startup_share_option")
		return
	})
	load(func() (e error) { p.eventRows, e = plainTable[pdb.Event](export, "event"); return })
	load(func() (e error) { p.snapshots, e = plainTable[pdb.AccountSnapshot](export, "account_snapshot"); return })
	load(func() (e error) { p.accountTypes, e = plainTable[pdb.AccountType](export, "account_type"); return })
	load(func() (e error) {
		p.categories, e = plainTable[pdb.TransferTemplateCategory](export, "transfer_template_category")
		return
	})
	load(func() (e error) { p.sweParams, e = plainTable[pdb.SweYearlyParam](export, "swe_yearly_params"); return })
	load(func() (e error) { p.billAccountRows, e = plainTable[pdb.BillAccount](export, "bill_account"); return })
	load(func() (e error) { p.settings, e = plainTable[pdb.AppSetting](export, "app_setting"); return })
	load(func() (e error) { p.specialDates, e = plainTable[pdb.SpecialDate](export, "special_date"); return })
	if err != nil {
		return nil, err
	}

	// Each list in the order of the query the Service reads it with (sqlc/queries).
	byOwner := func(aOwner, aID, bOwner, bID string) int {
		return cmp.Or(cmp.Compare(aOwner, bOwner), cmp.Compare(aID, bID))
	}
	ordered(st.accounts, func(a, b pdb.Account) int { return byOwner(a.Name, a.ID, b.Name, b.ID) })
	ordered(st.growthModels, func(a, b pdb.GrowthModel) int { return cmp.Compare(a.ID, b.ID) })
	ordered(st.transferTemplates, func(a, b pdb.TransferTemplate) int {
		return cmp.Or(cmp.Compare(a.Recurrence, b.Recurrence), cmp.Compare(a.Priority, b.Priority), cmp.Compare(a.Name, b.Name),
			cmp.Compare(a.StartDate, b.StartDate), cmp.Compare(a.CreatedAt, b.CreatedAt))
	})
	ordered(st.transferTemplateEnds, func(a, b pdb.TransferTemplateEnd) int {
		return byOwner(a.TransferTemplateID, a.ID, b.TransferTemplateID, b.ID)
	})
	ordered(st.salaries, func(a, b pdb.Salary) int { return byOwner(a.Name, a.ID, b.Name, b.ID) })
	ordered(st.salaryAmounts, func(a, b pdb.SalaryAmount) int { return byOwner(a.SalaryID, a.ID, b.SalaryID, b.ID) })
	ordered(st.salaryAdjustments, func(a, b pdb.SalaryAdjustment) int { return byOwner(a.SalaryID, a.ID, b.SalaryID, b.ID) })
	ordered(st.partialParentalLeaves, func(a, b pdb.PartialParentalLeave) int { return byOwner(a.SalaryID, a.ID, b.SalaryID, b.ID) })
	ordered(st.fullParentalLeaves, func(a, b pdb.FullParentalLeave) int { return byOwner(a.SalaryID, a.ID, b.SalaryID, b.ID) })
	ordered(st.salaryEnds, func(a, b pdb.SalaryEnd) int { return byOwner(a.SalaryID, a.ID, b.SalaryID, b.ID) })
	ordered(st.bills, func(a, b pdb.Bill) int {
		return cmp.Or(cmp.Compare(a.BillAccountID, b.BillAccountID), cmp.Compare(a.Name, b.Name), cmp.Compare(a.ID, b.ID))
	})
	ordered(st.billAmounts, func(a, b pdb.BillAmount) int { return byOwner(a.BillID, a.ID, b.BillID, b.ID) })
	ordered(st.billEnds, func(a, b pdb.BillEnd) int { return byOwner(a.BillID, a.ID, b.BillID, b.ID) })
	ordered(st.startupShareAccounts, func(a, b pdb.StartupShareAccount) int { return cmp.Compare(a.AccountID, b.AccountID) })
	ordered(st.investmentRounds, func(a, b pdb.InvestmentRound) int { return byOwner(a.AccountID, a.ID, b.AccountID, b.ID) })
	ordered(st.shareChanges, func(a, b pdb.ShareChange) int { return byOwner(a.AccountID, a.ID, b.AccountID, b.ID) })
	ordered(st.startupShareOptions, func(a, b pdb.StartupShareOption) int {
		return cmp.Or(cmp.Compare(a.AccountID, b.AccountID), cmp.Compare(a.GrantDate, b.GrantDate), cmp.Compare(a.ID, b.ID))
	})
	ordered(p.eventRows, func(a, b pdb.Event) int {
		return cmp.Or(cmp.Compare(a.Date, b.Date), cmp.Compare(a.Name, b.Name), cmp.Compare(a.ID, b.ID))
	})
	ordered(p.snapshots, func(a, b pdb.AccountSnapshot) int {
		return cmp.Or(cmp.Compare(a.AccountID, b.AccountID), cmp.Compare(a.Date, b.Date))
	})
	ordered(p.accountTypes, func(a, b pdb.AccountType) int { return byOwner(a.Name, a.ID, b.Name, b.ID) })
	ordered(p.categories, func(a, b pdb.TransferTemplateCategory) int { return byOwner(a.Name, a.ID, b.Name, b.ID) })
	ordered(p.sweParams, func(a, b pdb.SweYearlyParam) int {
		return cmp.Or(cmp.Compare(a.ValidFrom, b.ValidFrom), cmp.Compare(a.ID, b.ID))
	})
	ordered(p.billAccountRows, func(a, b pdb.BillAccount) int { return byOwner(a.Name, a.ID, b.Name, b.ID) })
	ordered(p.settings, func(a, b pdb.AppSetting) int { return cmp.Compare(a.Key, b.Key) })
	ordered(p.specialDates, func(a, b pdb.SpecialDate) int {
		return cmp.Or(cmp.Compare(a.Date, b.Date), cmp.Compare(a.Name, b.Name), cmp.Compare(a.ID, b.ID))
	})

	// Service.loadStoredEntries reads the Forecast Start only when a share change names a Cash Account.
	if slices.ContainsFunc(st.shareChanges, func(c pdb.ShareChange) bool { return c.CashAccountID != nil }) {
		// Its error fails every loading of the stored entries.
		st.forecastStart, st.hasForecastStart, p.storedErr = p.forecastStart(context.Background())
	}

	for _, r := range given.Rates {
		p.rates[[2]string{r.From, r.To}] = r
	}
	tax := plainTaxData{numbers: make(map[swe.TaxTableNumberKey]RefTaxNumber), tables: make(map[swe.TaxTableKey]RefTaxTable)}
	for _, n := range given.Tax.TableNumbers {
		tax.numbers[swe.TaxTableNumberKey{Kommun: n.Kommun, Forsamling: n.Forsamling, Year: n.Year, ChurchMember: n.ChurchMember}] = n
	}
	for _, t := range given.Tax.Tables {
		if t.Ref != "" {
			if readRef == nil {
				return nil, fmt.Errorf("no way to read %s", t.Ref)
			}
			if t.Rows, err = readRef(t.Ref); err != nil {
				return nil, err
			}
		}
		tax.tables[swe.TaxTableKey{Number: t.Number, Year: t.Year}] = t
	}
	p.taxed = &Service{sweClient: swe.NewClient(nil, swe.WithTaxData(tax))}
	return p, nil
}

// plainTaxData answers with the tax data a case was recorded with. A question the recording didn't
// ask is a mistake in the plain entry point, not missing tax data, so it has its own error.
type plainTaxData struct {
	numbers map[swe.TaxTableNumberKey]RefTaxNumber
	tables  map[swe.TaxTableKey]RefTaxTable
}

func (d plainTaxData) TaxTableNumber(_ context.Context, kommun, forsamling, year string, churchMember bool) (int, error) {
	n, ok := d.numbers[swe.TaxTableNumberKey{Kommun: kommun, Forsamling: forsamling, Year: year, ChurchMember: churchMember}]
	switch {
	case !ok:
		return 0, fmt.Errorf("the case was not given the tax table number of %s/%s/%s", kommun, forsamling, year)
	case n.Error != "":
		return 0, errors.New(n.Error)
	}
	return *n.Number, nil
}

func (d plainTaxData) TaxTable(_ context.Context, tableNumber int, year string) ([]swe.TaxTableRow, error) {
	t, ok := d.tables[swe.TaxTableKey{Number: tableNumber, Year: year}]
	switch {
	case !ok:
		return nil, fmt.Errorf("the case was not given tax table %d of %s", tableNumber, year)
	case t.Error != "":
		return nil, errors.New(t.Error)
	}
	var rows []swe.TaxTableRow
	for _, r := range t.Rows {
		rows = append(rows, swe.TaxTableRow{From: r[0], To: r[1], Percent: r[2] != 0, Tax: r[3]})
	}
	return rows, nil
}

// setting is Queries.GetSetting.
func (p *plainRefSource) setting(key string) (string, bool) {
	for _, row := range p.settings {
		if row.Key == key {
			return row.Value, true
		}
	}
	return "", false
}

// defaultCurrency is Service.GetDefaultCurrency.
func (p *plainRefSource) defaultCurrency() string {
	if value, ok := p.setting(settingDefaultCurrency); ok {
		return value
	}
	return "SEK"
}

// forecastSettings is Service.GetForecastSettings.
func (p *plainRefSource) forecastSettings() (ForecastSettings, error) {
	fs := ForecastSettings{Samples: DefaultForecastSamples, Interval: DefaultForecastInterval, StartDays: DefaultForecastStartDays}
	for _, row := range p.settings {
		switch row.Key {
		case settingForecastSamples:
			var err error
			fs.Samples, err = strconv.ParseInt(row.Value, 10, 64)
			if err != nil {
				return ForecastSettings{}, fmt.Errorf("the stored forecast samples %q are not a number", row.Value)
			}
		case settingForecastSnapshotInterval:
			fs.Interval = date.Cron(row.Value)
		case settingForecastStartDays:
			fs.StartDays = date.Cron(row.Value)
		}
	}
	return fs, nil
}

func (p *plainRefSource) isStartup(accountID string) bool {
	return slices.ContainsFunc(p.stored.startupShareAccounts, func(a pdb.StartupShareAccount) bool { return a.AccountID == accountID })
}

// forecastStart is Service.loadForecastStart, with Queries.GetLatestSnapshotDate.
func (p *plainRefSource) forecastStart(context.Context) (date.Date, bool, error) {
	settings, err := p.forecastSettings()
	if err != nil {
		return 0, false, err
	}
	if err := settings.checkStartDays(); err != nil {
		return 0, false, fmt.Errorf("the stored Forecast Settings: %w", err)
	}
	var latest int64
	found := false
	for _, s := range p.snapshots {
		if !p.isStartup(s.AccountID) && (!found || s.Date > latest) {
			latest, found = s.Date, true
		}
	}
	if !found {
		return 0, false, nil
	}
	return firstForecastStartDay(date.Date(latest), settings.StartDays), true, nil
}

// listEvents is Service.ListEvents.
func (p *plainRefSource) listEvents() []Event {
	events := make([]Event, len(p.eventRows))
	for i, row := range p.eventRows {
		events[i] = eventFromDB(row)
	}
	return events
}

func (p *plainRefSource) events(context.Context) ([]Event, error) { return p.listEvents(), nil }

// loadPlacings is Service.loadPlacings.
func (p *plainRefSource) loadPlacings() (*placings, error) {
	if p.storedErr != nil {
		return nil, p.storedErr
	}
	return &placings{events: p.listEvents(), stored: p.stored, unplanned: make(map[string]*plans)}, nil
}

// placeEvents is Service.placeEvents.
func (p *plainRefSource) placeEvents(placements EventPlacements) (*plans, error) {
	pl, err := p.loadPlacings()
	if err != nil {
		return nil, err
	}
	return placeEntries(pl.events, pl.stored, placements)
}

func (p *plainRefSource) baseline(context.Context) (*plans, error) { return p.placeEvents(nil) }

// listSweYearlyParams is Service.ListSweYearlyParams.
func (p *plainRefSource) listSweYearlyParams() []SweYearlyParams {
	result := make([]SweYearlyParams, len(p.sweParams))
	for i, r := range p.sweParams {
		result[i] = sweYearlyParamsFromDB(r)
	}
	return result
}

// segmentSalaries is Service.segmentSalaries.
func (p *plainRefSource) segmentSalaries(ctx context.Context, salaries []Salary) {
	params := p.listSweYearlyParams()
	for i := range salaries {
		if salaries[i].IsGross {
			salaries[i].segments, salaries[i].segmentsErr = p.taxed.segment(ctx, salaries[i], params)
		}
	}
}

// salaryPayments is Service.salaryPayments.
func (p *plainRefSource) salaryPayments(ctx context.Context, salaries []Salary) []payment {
	salaries = slices.Clone(salaries)
	p.segmentSalaries(ctx, salaries)
	payments := make([]payment, len(salaries))
	for i, sal := range salaries {
		payments[i] = payment{name: sal.Name, eventID: sal.EventID, source: TransferTemplateSource{Type: TransferSourceSalary, EntityID: sal.ID, Label: sal.Name}}
		payments[i].templates, payments[i].err = sal.GenerateTransferTemplates()
	}
	return payments
}

// billAmountConverter is Service.billAmountConverter, with the rates the case was given.
func (p *plainRefSource) billAmountConverter() func(bill *Bill) error {
	defaultCurrency := p.defaultCurrency()
	rates := make(map[string]float64)
	return func(bill *Bill) error {
		for j := range bill.Amounts {
			amount := &bill.Amounts[j]
			if amount.Currency == "" || amount.Currency == defaultCurrency {
				continue
			}
			rate, ok := rates[amount.Currency]
			if !ok {
				given, ok := p.rates[[2]string{amount.Currency, defaultCurrency}]
				var err error
				switch {
				case !ok:
					err = fmt.Errorf("the case was not given the rate from %s to %s", amount.Currency, defaultCurrency)
				case given.Error != "":
					err = errors.New(given.Error)
				}
				if err != nil {
					return fmt.Errorf("converting Bill Amounts in %s: %w", amount.Currency, err)
				}
				rate = float64(*given.Rate)
				rates[amount.Currency] = rate
			}
			amount.rate = rate
		}
		return nil
	}
}

// listBillAccounts is Service.ListBillAccounts.
func (p *plainRefSource) listBillAccounts() []BillAccount {
	result := make([]BillAccount, len(p.billAccountRows))
	for i, r := range p.billAccountRows {
		result[i] = billAccountFromDB(r)
	}
	return result
}

// billAccountsOf is Service.billAccountsOf.
func (p *plainRefSource) billAccountsOf(bills []Bill) []BillAccount {
	accounts := p.listBillAccounts()
	billsByAccount := make(map[string][]Bill)
	for _, b := range bills {
		billsByAccount[b.BillAccountID] = append(billsByAccount[b.BillAccountID], b)
	}
	for i := range accounts {
		accounts[i].Bills = billsByAccount[accounts[i].ID]
	}
	return accounts
}

// billPayments is Service.billPayments.
func (p *plainRefSource) billPayments(bills []Bill) []payment {
	convert := p.billAmountConverter()
	var payments []payment
	for _, ba := range p.billAccountsOf(bills) {
		for _, bill := range ba.Bills {
			pay := payment{name: bill.Name, eventID: bill.EventID, source: TransferTemplateSource{Type: TransferSourceBill, EntityID: bill.ID, Label: bill.Name, BillAccountID: ba.ID, BillAccountName: ba.Name}}
			bill.Amounts = slices.Clone(bill.Amounts)
			if pay.err = convert(&bill); pay.err == nil {
				pay.templates = bill.GenerateTransferTemplates(ba)
			}
			payments = append(payments, pay)
		}
	}
	return payments
}

// transferSchedule is Service.transferSchedule.
func (p *plainRefSource) transferSchedule(ctx context.Context, pln *plans) (*TransferSchedule, error) {
	salaryTemplates, err := transferTemplatesOf(p.salaryPayments(ctx, pln.salaries))
	if err != nil {
		return nil, fmt.Errorf("generating salary transfer templates: %w", err)
	}
	billTemplates, err := transferTemplatesOf(p.billPayments(pln.bills))
	if err != nil {
		return nil, fmt.Errorf("generating bill transfer templates: %w", err)
	}
	ts := &TransferSchedule{
		templates: slices.Clone(pln.transferTemplates),
		leftOut:   slices.Clone(pln.leftOutTransferTemplates),
	}
	for _, t := range append(salaryTemplates, billTemplates...) {
		if pln.usesLeftOutAccount(t) {
			ts.leftOut = append(ts.leftOut, t)
		} else {
			ts.templates = append(ts.templates, t)
		}
	}
	sortTransferTemplates(ts.templates)
	sortTransferTemplates(ts.leftOut)
	return ts, nil
}

// schedule is Service.TransferSchedule.
func (p *plainRefSource) schedule(ctx context.Context) (*TransferSchedule, error) {
	pln, err := p.placeEvents(nil)
	if err != nil {
		return nil, fmt.Errorf("placing the events: %w", err)
	}
	return p.transferSchedule(ctx, pln)
}

// unplannedPayments is Service.unplannedPayments.
func (p *plainRefSource) unplannedPayments(ctx context.Context, pl *placings) ([]TransferTemplate, []UnavailablePayment, error) {
	own, err := pl.atOwnDates()
	if err != nil {
		return nil, nil, err
	}
	var salaries []Salary
	for _, sal := range own.salaries {
		pln, inBaseline, err := pl.shownBy(sal.EventID)
		if err != nil {
			return nil, nil, err
		}
		if shown, ok := pln.salary(sal.ID); ok && !inBaseline {
			salaries = append(salaries, shown)
		}
	}
	var bills []Bill
	for _, b := range own.bills {
		pln, inBaseline, err := pl.shownBy(b.EventID)
		if err != nil {
			return nil, nil, err
		}
		if shown, ok := pln.bill(b.ID); ok && !inBaseline {
			bills = append(bills, shown)
		}
	}
	var templates []TransferTemplate
	var unavailable []UnavailablePayment
	for _, pay := range slices.Concat(p.salaryPayments(ctx, salaries), p.billPayments(bills)) {
		if pay.err != nil {
			unavailable = append(unavailable, UnavailablePayment{Name: pay.name, EventID: pay.eventID, Source: pay.source, Reason: pay.err.Error()})
			continue
		}
		for _, t := range pay.templates {
			t.EventID = pay.eventID
			templates = append(templates, t)
		}
	}
	sortTransferTemplates(templates)
	return templates, unavailable, nil
}

// listCategories is Service.ListCategories.
func (p *plainRefSource) listCategories() []TransferTemplateCategory {
	var result []TransferTemplateCategory
	for _, c := range p.categories {
		result = append(result, categoryFromDB(c))
	}
	return result
}

// listAccountTypes is Service.ListAccountTypes.
func (p *plainRefSource) listAccountTypes() []AccountType {
	result := make([]AccountType, len(p.accountTypes))
	for i := range p.accountTypes {
		result[i] = accountTypeFromDB(p.accountTypes[i])
	}
	return result
}

// listSpecialDates is Service.ListSpecialDates.
func (p *plainRefSource) listSpecialDates() []SpecialDate {
	result := make([]SpecialDate, len(p.specialDates))
	for i := range p.specialDates {
		result[i] = specialDateFromDB(p.specialDates[i])
	}
	return result
}

// templatesView is Service.GetTransferTemplatesPageData.
func (p *plainRefSource) templatesView(ctx context.Context) (*TransferTemplatesView, error) {
	pl, err := p.loadPlacings()
	if err != nil {
		return nil, err
	}
	baseline, err := pl.inBaseline()
	if err != nil {
		return nil, fmt.Errorf("placing the events: %w", err)
	}
	schedule, err := p.transferSchedule(ctx, baseline)
	if err != nil {
		return nil, fmt.Errorf("loading transfer schedule: %w", err)
	}
	unplanned, unavailable, err := p.unplannedPayments(ctx, pl)
	if err != nil {
		return nil, err
	}
	v := newTransferTemplatesView(schedule, date.Today(), accountsListFromDB(pl.stored.accounts), p.listCategories(), pl.events)
	v.LeftOut = slices.Concat(v.LeftOut, unplanned)
	sortTransferTemplates(v.LeftOut)
	v.Unavailable = unavailable
	return v, nil
}

// forecast is Service.loadForecast.
func (p *plainRefSource) forecast(ctx context.Context, placements EventPlacements) (*forecast, error) {
	pln, err := p.placeEvents(placements)
	if err != nil {
		return nil, fmt.Errorf("placing the events: %w", err)
	}
	schedule, err := p.transferSchedule(ctx, pln)
	if err != nil {
		return nil, fmt.Errorf("loading transfer schedule: %w", err)
	}
	if err := schedule.checkRecurrences(); err != nil {
		return nil, err
	}
	f := &forecast{
		events:        pln.events,
		accounts:      pln.accounts,
		snapshots:     make(map[string][]AccountSnapshot),
		growthModels:  make(map[string]finance.GrowthModel, len(pln.accounts)),
		startupShares: pln.startupShares,
		sweParams:     p.listSweYearlyParams(),
		schedule:      schedule,
	}
	if f.start, f.hasStart, err = p.forecastStart(ctx); err != nil {
		return nil, err
	}
	for _, row := range p.snapshots {
		if _, ok := pln.startupShareAccounts[row.AccountID]; !ok && !pln.leftOutAccounts[row.AccountID] {
			f.snapshots[row.AccountID] = append(f.snapshots[row.AccountID], accountSnapshotFromDB(row))
		}
	}
	growthModels := make(map[string]GrowthModels)
	for _, gm := range pln.growthModels {
		growthModels[gm.AccountID] = append(growthModels[gm.AccountID], gm)
	}
	for _, acc := range pln.accounts {
		if err := cashFlowError(acc.CashFlowFrequency, acc.CashFlowDestinationID); err != nil {
			return nil, fmt.Errorf("account %s has invalid cash-flow frequency %q: %w", acc.ID, acc.CashFlowFrequency, err)
		}
		growth, err := growthModels[acc.ID].ToFinance()
		if err != nil {
			return nil, fmt.Errorf("loading the growth models of %s: %w", acc.Name, err)
		}
		f.growthModels[acc.ID] = growth
	}
	return f, nil
}

// latestSnapshots is Service.latestSnapshots, with Queries.ListLatestSnapshotPerAccount.
func (p *plainRefSource) latestSnapshots() map[string]AccountSnapshot {
	snapshots := make(map[string]AccountSnapshot)
	for _, row := range p.snapshots { // by account and date: the last of an account is its latest
		snapshots[row.AccountID] = accountSnapshotFromDB(row)
	}
	return snapshots
}

// accountsDetailed is Service.ListAccountsDetailed. The Service seeds its random numbers from the
// clock there, for values that are all fixed.
func (p *plainRefSource) accountsDetailed(_ context.Context, today date.Date) ([]AccountDetailed, error) {
	accs := accountsListFromDB(p.stored.accounts)
	snapshots := p.latestSnapshots()
	pln, err := p.placeEvents(nil)
	if err != nil {
		return nil, err
	}
	ucfg := uncertain.NewConfig(0, 1)
	for accountID, ss := range pln.startupShares {
		if _, hasSnapshot := snapshots[accountID]; hasSnapshot {
			continue
		}
		if round := ss.latestRoundOn(today); round != nil {
			snapshots[accountID] = AccountSnapshot{AccountID: accountID, Date: round.Date, Balance: ss.growthOn(today).Balance(ucfg)}
		}
	}
	return accountsDetailed(accs, snapshots, growthModelsAppliedOn(pln, today), pln.startupShareAccounts), nil
}

// startupSummary is the DerivedStartupShareSummary of Service.GetAccountEditPageData.
func (p *plainRefSource) startupSummary(_ context.Context, accountID string) (*DerivedStartupShareSummary, error) {
	pl, err := p.loadPlacings()
	if err != nil {
		return nil, err
	}
	accs := accountsListFromDB(pl.stored.accounts)
	i := slices.IndexFunc(accs, func(a Account) bool { return a.ID == accountID })
	if i < 0 {
		return nil, fmt.Errorf("getting account: %w", sql.ErrNoRows)
	}
	if !p.isStartup(accountID) {
		return nil, nil
	}
	return pl.startupShareSummary(accs[i], date.Today())
}

// salaries is Service.loadSalaries for every Salary, as Service.GetSalariesPageData lists them.
func (p *plainRefSource) salaries(ctx context.Context) ([]Salary, error) {
	pl, err := p.loadPlacings()
	if err != nil {
		return nil, err
	}
	own, err := pl.atOwnDates()
	if err != nil {
		return nil, err
	}
	var salaries, paid []Salary
	for _, sal := range own.salaries {
		pln, inBaseline, err := pl.shownBy(sal.EventID)
		if err != nil {
			return nil, err
		}
		shown, _ := pln.salary(sal.ID)
		sal.leftOut = !inBaseline
		salaries, paid = append(salaries, sal), append(paid, shown)
	}
	p.segmentSalaries(ctx, paid)
	for i := range salaries {
		salaries[i].paid = &paid[i]
	}
	return salaries, nil
}

// billAccounts is Service.loadBillAccounts, sorted as Service.GetBillAccountsPageData sorts them.
func (p *plainRefSource) billAccounts(context.Context) ([]BillAccount, error) {
	pl, err := p.loadPlacings()
	if err != nil {
		return nil, err
	}
	own, err := pl.atOwnDates()
	if err != nil {
		return nil, err
	}
	convert := p.billAmountConverter()
	bills := slices.Clone(own.bills)
	for i, b := range bills {
		pln, inBaseline, err := pl.shownBy(b.EventID)
		if err != nil {
			return nil, err
		}
		charged, _ := pln.bill(b.ID)
		if err := convert(&charged); err != nil {
			if inBaseline {
				return nil, err
			}
			charged.Amounts, bills[i].chargeErr = nil, err
		}
		bills[i].charges, bills[i].leftOut = &charged, !inBaseline
	}
	accounts := p.billAccountsOf(bills)
	for i := range accounts {
		SortBillsByAmount(accounts[i].Bills)
	}
	return accounts, nil
}

// listBudgetAccounts is Service.ListBudgetAccounts.
func (p *plainRefSource) listBudgetAccounts(today date.Date) ([]AccountDetailed, error) {
	pln, err := p.placeEvents(nil)
	if err != nil {
		return nil, err
	}
	var budgetAccs []Account
	for _, acc := range pln.accounts {
		if acc.BudgetCategoryID != nil {
			budgetAccs = append(budgetAccs, acc)
		}
	}
	if len(budgetAccs) == 0 {
		return nil, nil
	}
	return accountsDetailed(budgetAccs, p.latestSnapshots(), growthModelsAppliedOn(pln, today), nil), nil
}

// budget is Service.GetBudgetData.
func (p *plainRefSource) budget(ctx context.Context) (*BudgetView, error) {
	today := date.Today()
	schedule, err := p.schedule(ctx)
	if err != nil {
		return nil, fmt.Errorf("loading transfer schedule: %w", err)
	}
	budgetAccounts, err := p.listBudgetAccounts(today)
	if err != nil {
		return nil, fmt.Errorf("listing budget accounts: %w", err)
	}
	return plainBudgetView(today, schedule, budgetAccounts, p.listCategories())
}

// recordedBalances is Service.recordedBalances, with Queries.ListSnapshotHistoryWithType.
func (p *plainRefSource) recordedBalances(today date.Date) ([]recordedBalance, error) {
	accountType := make(map[string]string, len(p.stored.accounts))
	for _, acc := range p.stored.accounts {
		if acc.TypeID != nil {
			accountType[acc.ID] = *acc.TypeID
		}
	}
	// The query orders by date, the account's type and the account. An account without a type has
	// NULL there, which SQLite puts first, as the empty string is here.
	rows := slices.Clone(p.snapshots)
	slices.SortStableFunc(rows, func(a, b pdb.AccountSnapshot) int {
		return cmp.Or(cmp.Compare(a.Date, b.Date), cmp.Compare(accountType[a.AccountID], accountType[b.AccountID]), cmp.Compare(a.AccountID, b.AccountID))
	})
	pln, err := p.placeEvents(nil)
	if err != nil {
		return nil, err
	}
	recorded := make([]recordedBalance, 0, len(rows))
	var snapshotDays []date.Date
	for _, r := range rows {
		if _, ok := pln.startupShareAccounts[r.AccountID]; ok || date.Date(r.Date).After(today) {
			continue
		}
		snapshotDays = append(snapshotDays, date.Date(r.Date))
		var v uncertain.Value
		if err := v.Decode(r.Balance); err != nil {
			return nil, fmt.Errorf("decoding balance: %w", err)
		}
		recorded = append(recorded, recordedBalance{accountID: r.AccountID, typeID: accountType[r.AccountID], day: date.Date(r.Date), balance: v.Mean()})
	}
	typeIDs := make(map[string]string, len(pln.accounts))
	for _, acc := range pln.accounts {
		typeIDs[acc.ID] = acc.TypeID
	}
	slices.Sort(snapshotDays)
	snapshotDays = slices.Compact(snapshotDays)
	ucfg := uncertain.NewConfig(0, 1)
	for _, accountID := range slices.Sorted(maps.Keys(pln.startupShares)) {
		ss := pln.startupShares[accountID]
		for _, day := range snapshotDays {
			if balance, ok := ss.balanceOn(ucfg, day); ok {
				recorded = append(recorded, recordedBalance{accountID: accountID, typeID: typeIDs[accountID], day: day, balance: balance})
			}
		}
	}
	slices.SortStableFunc(recorded, func(a, b recordedBalance) int { return cmp.Compare(a.day, b.day) })
	return recorded, nil
}

// history is Service.balanceHistory.
func (p *plainRefSource) history(_ context.Context, today date.Date) (map[string][]BalancePoint, error) {
	recorded, err := p.recordedBalances(today)
	if err != nil {
		return nil, err
	}
	return plainBalanceHistory(recorded)
}

// dashboard is Service.GetDashboardData.
func (p *plainRefSource) dashboard(ctx context.Context) (*DashboardView, error) {
	today := date.Today()
	budget, err := p.budget(ctx)
	if err != nil {
		return nil, fmt.Errorf("computing budget view: %w", err)
	}
	accounts, err := p.accountsDetailed(ctx, today)
	if err != nil {
		return nil, fmt.Errorf("listing accounts: %w", err)
	}
	accountTypes := p.listAccountTypes()
	groups := groupAccountsByType(accounts, accountTypes)
	history, err := p.history(ctx, today)
	if err != nil {
		return nil, fmt.Errorf("building balance history chart: %w", err)
	}
	chart, err := plainBalanceHistoryChart(history, accountTypes)
	if err != nil {
		return nil, fmt.Errorf("building balance history chart: %w", err)
	}
	return &DashboardView{
		NetWorth:            newNetWorth(accounts),
		Budget:              budget,
		AccountTypeGroups:   groups,
		AccountChartData:    buildAccountChartData(groups),
		BalanceHistoryChart: chart,
		HasSpecialDates:     len(p.specialDates) > 0,
	}, nil
}

// transfersView is Service.ComputeTransfersView. The Service seeds its random numbers from the clock
// there, for one sample.
func (p *plainRefSource) transfersView(ctx context.Context, day date.Date, amounts map[string]float64) (*TransfersView, error) {
	f, err := p.forecast(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("loading the Forecast: %w", err)
	}
	return plainTransfersView(ctx, f, day, amounts)
}

// transferChart is Service.GetTransferChartData.
func (p *plainRefSource) transferChart(ctx context.Context, groupBy TransferChartGroupBy) (*TransferChartDataEnvelope, error) {
	schedule, err := p.schedule(ctx)
	if err != nil {
		return nil, fmt.Errorf("loading transfer schedule: %w", err)
	}
	return plainTransferChart(schedule, accountsListFromDB(p.stored.accounts), p.listAccountTypes(), groupBy, date.Today())
}

// predict is Service.RunPrediction for a Forecast by account, which is all the reference runs. The
// Service seeds its random numbers from the clock; the values here are all fixed.
func (p *plainRefSource) predict(ctx context.Context, eventHandler PredictionEventHandler, params PredictionParams) error {
	params, err := params.WithDefaults()
	if err != nil {
		return err
	}
	if params.GroupBy != GroupByNone {
		return fmt.Errorf("the plain entry point only runs a Forecast by account, not by %s", params.GroupBy)
	}
	f, err := p.forecast(ctx, params.Placements)
	if err != nil {
		return fmt.Errorf("loading the Forecast: %w", err)
	}
	ucfg := uncertain.NewConfig(0, *params.Samples)
	quantile := *params.Quantile
	fold := &forecastFold{
		eventHandler: eventHandler,
		ucfg:         ucfg,
		groups:       forecastGroups(params.GroupBy, f.accounts, p.listAccountTypes()),
		bounds:       quantile != 0,
		q1:           (1 - quantile) / 2,
		q2:           (1 + quantile) / 2,
	}
	var end date.Date
	switch {
	case !f.hasStart:
	case params.Through.IsZero():
		end = f.start.Add(*params.Duration)
	case params.Through.After(f.start):
		end = params.Through.Add(date.Day)
	default:
		end = f.start
	}
	today := date.Today()
	marklines := dateLines(p.listSpecialDates(), f.events, today)
	chartEnd := end
	if !f.hasStart {
		chartEnd = marklines[len(marklines)-1].Date
	}
	if err := eventHandler.Setup(PredictionSetupEvent{
		Max:       chartEnd,
		Entities:  fold.entities(f.history(ucfg)),
		Marklines: marklines,
	}); err != nil {
		return fmt.Errorf("sending the setup: %w", err)
	}
	if f.hasStart && f.start.Before(end) {
		if err := finance.RunForecast(ctx, ucfg, f.start, end, params.SnapshotInterval, f.entities(ucfg, f.start), f.schedule.ForecastTransfers(), finance.CompositeRecorder{ReportRecorder: fold}); err != nil {
			return fmt.Errorf("running the Forecast: %w", err)
		}
	}
	return eventHandler.Close()
}
