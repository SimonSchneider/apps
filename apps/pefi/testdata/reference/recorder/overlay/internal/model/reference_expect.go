package model

// This file is part of the pefi reference recorder, not of pefigo. It turns what pefigo's own code
// works out for the stored data into the "expect" of a reference case. Where the numbers come from is
// a refSource: the database-backed Service (reference_source_db.go), which is the truth, or plain rows
// (reference_source_plain.go), which must agree with it.

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strings"

	"github.com/SimonSchneider/goslu/date"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
)

// refSource gives the reference what pefigo works out, each method as one Service method does.
type refSource interface {
	events(ctx context.Context) ([]Event, error)
	forecastStart(ctx context.Context) (date.Date, bool, error)
	forecast(ctx context.Context, placements EventPlacements) (*forecast, error)
	baseline(ctx context.Context) (*plans, error)
	accountsDetailed(ctx context.Context, today date.Date) ([]AccountDetailed, error)
	startupSummary(ctx context.Context, accountID string) (*DerivedStartupShareSummary, error)
	templatesView(ctx context.Context) (*TransferTemplatesView, error)
	schedule(ctx context.Context) (*TransferSchedule, error)
	salaries(ctx context.Context) ([]Salary, error)
	billAccounts(ctx context.Context) ([]BillAccount, error)
	dashboard(ctx context.Context) (*DashboardView, error)
	budget(ctx context.Context) (*BudgetView, error)
	history(ctx context.Context, today date.Date) (map[string][]BalancePoint, error)
	transfersView(ctx context.Context, day date.Date, amounts map[string]float64) (*TransfersView, error)
	transferChart(ctx context.Context, groupBy TransferChartGroupBy) (*TransferChartDataEnvelope, error)
	predict(ctx context.Context, h PredictionEventHandler, params PredictionParams) error
}

// num is a number of a case, written with full precision. JSON has no NaN or infinity, so those are
// written as the strings "NaN", "Infinity" and "-Infinity".
type num float64

func (n num) MarshalJSON() ([]byte, error) {
	f := float64(n)
	switch {
	case math.IsNaN(f):
		return []byte(`"NaN"`), nil
	case math.IsInf(f, 1):
		return []byte(`"Infinity"`), nil
	case math.IsInf(f, -1):
		return []byte(`"-Infinity"`), nil
	}
	return json.Marshal(f)
}

func numPtr(f *float64) *num {
	if f == nil {
		return nil
	}
	n := num(*f)
	return &n
}

func nums(fs []float64) []num {
	ns := make([]num, len(fs))
	for i, f := range fs {
		ns[i] = num(f)
	}
	return ns
}

// RefError stands in the place of a part of expect that pefigo fails to work out, with its error.
type RefError struct {
	Error string `json:"error"`
}

// RefGiven is everything a case's numbers were worked out from that isn't in its export.
type RefGiven struct {
	Tax       RefTax                       `json:"tax"`
	Rates     []RefRate                    `json:"rates"`
	Forecasts map[string]RefForecastParams `json:"forecasts"`
	// TransferAmounts are the amounts entered on the Transfer Calculator for
	// expect.transfer_calculator_entered, by Transfer Template ID.
	TransferAmounts map[string]num `json:"transfer_amounts,omitempty"`
	// TransferDays are the other days the Transfer Calculator is asked for, for
	// expect.transfer_calculator_days, each with the amounts entered.
	TransferDays []RefTransferDay `json:"transfer_days,omitempty"`
}

type RefTransferDay struct {
	Day     date.Date      `json:"day"`
	Amounts map[string]num `json:"amounts"`
}

type RefTax struct {
	TableNumbers []RefTaxNumber `json:"table_numbers"`
	Tables       []RefTaxTable  `json:"tables"`
}

type RefTaxNumber struct {
	Kommun       string `json:"kommun"`
	Forsamling   string `json:"forsamling"`
	Year         string `json:"year"`
	ChurchMember bool   `json:"church_member"`
	Number       *int   `json:"number,omitempty"`
	Error        string `json:"error,omitempty"`
}

type RefTaxTable struct {
	Number int    `json:"number"`
	Year   string `json:"year"`
	// Rows are [from, to, percent, tax]: percent is 1 for a row whose tax is a percentage of the whole
	// income. Ref names a file of refdata that holds the rows instead.
	Rows  [][4]float64 `json:"rows,omitempty"`
	Ref   string       `json:"ref,omitempty"`
	Error string       `json:"error,omitempty"`
}

type RefRate struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Rate  *num   `json:"rate,omitempty"`
	Error string `json:"error,omitempty"`
}

type RefForecastParams struct {
	DurationDays int64  `json:"duration_days"`
	Interval     string `json:"interval"`
	Samples      int64  `json:"samples"`
	GroupBy      string `json:"group_by"`
	// Placements place Events differently from the Baseline, by Event ID.
	Placements map[string]RefPlacement `json:"placements,omitempty"`
}

type RefPlacement struct {
	Date    *date.Date `json:"date,omitempty"`
	LeftOut bool       `json:"left_out,omitempty"`
}

func (p RefForecastParams) predictionParams(samples int64) PredictionParams {
	params := PredictionParams{
		Duration:         ptr(date.Duration(p.DurationDays)),
		Samples:          ptr(samples),
		Quantile:         ptr(0.0),
		SnapshotInterval: date.Cron(p.Interval),
		GroupBy:          GroupBy(p.GroupBy),
	}
	if p.Placements != nil {
		params.Placements = make(EventPlacements, len(p.Placements))
		for id, pl := range p.Placements {
			placement := EventPlacement{LeftOut: pl.LeftOut}
			if pl.Date != nil {
				placement.Date = *pl.Date
			}
			params.Placements[id] = placement
		}
	}
	return params
}

// RefExpect is what pefigo works out for a case. Every part that can fail holds a RefError when it
// does.
type RefExpect struct {
	ForecastStart any `json:"forecast_start"`
	// ForecastError is why the Baseline's Forecast can't be loaded, such as a Bill Amount in a
	// currency without an Exchange Rate. No account then has a starting balance.
	ForecastError        string         `json:"forecast_error,omitempty"`
	Baseline             any            `json:"baseline"`
	Accounts             any            `json:"accounts"`
	NetWorth             any            `json:"net_worth"`
	StartupShares        any            `json:"startup_shares"`
	Schedule             any            `json:"schedule"`
	Salaries             any            `json:"salaries"`
	Bills                any            `json:"bills"`
	Dashboard            any            `json:"dashboard"`
	BalanceHistory       any            `json:"balance_history"`
	Budget               any            `json:"budget"`
	TransferCalculator   any            `json:"transfer_calculator"`
	TransferCalcEntered  any            `json:"transfer_calculator_entered,omitempty"`
	TransferCalcDays     []any          `json:"transfer_calculator_days,omitempty"`
	Cashflows            map[string]any `json:"cashflows"`
	Forecasts            map[string]any `json:"forecasts,omitempty"`
	forecastDisagreement []string       // not written: see buildRefExpect
	transferAmounts      map[string]num // not written: what was entered for TransferCalcEntered
	transferDays         []RefTransferDay
	placements           map[string]RefPlacement
}

type RefBaseline struct {
	// Events are the Events the Baseline places, by date, name and ID.
	Events []RefEvent `json:"events"`
	// LeftOutEvents are the unplanned Events, which the Baseline leaves out.
	LeftOutEvents []RefEvent `json:"left_out_events"`
	// LeftOutAccounts are the IDs of the accounts the Baseline leaves out, sorted.
	LeftOutAccounts []string `json:"left_out_accounts"`
}

type RefEvent struct {
	ID   string    `json:"id"`
	Name string    `json:"name"`
	Date date.Date `json:"date"`
}

type RefAccount struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// InBaseline is false for an account of an unplanned Event.
	InBaseline bool `json:"in_baseline"`
	// CurrentBalance is the mean of the latest Snapshot, or of a Startup Share account without
	// Snapshots its derived balance today. null without either.
	CurrentBalance     *num       `json:"current_balance"`
	CurrentBalanceDate *date.Date `json:"current_balance_date"`
	// GrowthModelID is the growth model the Baseline applies today.
	GrowthModelID *string `json:"growth_model_id"`
	AnnualRate    *num    `json:"annual_rate"`
	// StartingBalance is the mean of the account's balance on the Forecast Start. null without a
	// Forecast, or for an account the Baseline leaves out.
	StartingBalance *num `json:"starting_balance"`
}

type RefNetWorth struct {
	Total       num `json:"total"`
	Assets      num `json:"assets"`
	Liabilities num `json:"liabilities"`
}

type RefStartupShares struct {
	AccountID                string     `json:"account_id"`
	SharesOwned              num        `json:"shares_owned"`
	TotalShares              num        `json:"total_shares"`
	AvgPurchasePricePerShare num        `json:"avg_purchase_price_per_share"`
	Balance                  *num       `json:"balance"`
	History                  []RefPoint `json:"history"`
}

type RefPoint struct {
	Date    date.Date `json:"date"`
	Balance num       `json:"balance"`
}

type RefSource struct {
	Type            string `json:"type"`
	EntityID        string `json:"entity_id"`
	Label           string `json:"label"`
	BillAccountID   string `json:"bill_account_id"`
	BillAccountName string `json:"bill_account_name"`
}

type RefTemplate struct {
	ID            string     `json:"id"`
	Name          string     `json:"name"`
	FromAccountID string     `json:"from_account_id"`
	ToAccountID   string     `json:"to_account_id"`
	AmountType    string     `json:"amount_type"`
	AmountFixed   num        `json:"amount_fixed"`
	AmountPercent num        `json:"amount_percent"`
	Priority      int64      `json:"priority"`
	Recurrence    string     `json:"recurrence"`
	StartDate     date.Date  `json:"start_date"`
	EndDate       *date.Date `json:"end_date"`
	Enabled       bool       `json:"enabled"`
	CategoryID    *string    `json:"budget_category_id"`
	EventID       string     `json:"event_id"`
	Source        *RefSource `json:"source"`
}

type RefRow struct {
	RefTemplate
	Amount  num      `json:"amount"`
	State   string   `json:"state"`
	Members []RefRow `json:"members,omitempty"`
}

type RefLeftOut struct {
	RefTemplate
	// Reason is "event" for a Transfer Template of an unplanned Event, and "account" for one that
	// moves money from or to an account of an unplanned Event.
	Reason string `json:"reason"`
}

type RefAmount struct {
	ID     string `json:"id"`
	Amount num    `json:"amount"`
}

type RefUnavailable struct {
	Name    string    `json:"name"`
	EventID string    `json:"event_id"`
	Source  RefSource `json:"source"`
	Reason  string    `json:"reason"`
}

type RefSchedule struct {
	Rows            []RefRow         `json:"rows"`
	Monthly         []RefAmount      `json:"monthly"`
	MonthlyIncome   num              `json:"monthly_income"`
	MonthlyExpenses num              `json:"monthly_expenses"`
	LeftOut         []RefLeftOut     `json:"left_out"`
	Unavailable     []RefUnavailable `json:"unavailable"`
}

type RefBreakdown struct {
	GrossMonthly             num  `json:"gross_monthly"`
	VacationSupplement       num  `json:"vacation_supplement"`
	SickPayDeduction         num  `json:"sick_pay_deduction"`
	VABDeduction             num  `json:"vab_deduction"`
	PartialParentalDeduction num  `json:"partial_parental_deduction"`
	AdjustedGross            num  `json:"adjusted_gross"`
	Tax                      num  `json:"tax"`
	NetMonthly               num  `json:"net_monthly"`
	IsFullParentalLeave      bool `json:"is_full_parental_leave"`
	FKSjukCompensation       num  `json:"fk_sjuk_compensation"`
	PensionContribution      *num `json:"pension_contribution"`
}

type RefSegment struct {
	StartDate           date.Date    `json:"start_date"`
	EndDate             *date.Date   `json:"end_date"`
	NetSalary           num          `json:"net_salary"`
	PensionContribution *num         `json:"pension_contribution"`
	Breakdown           RefBreakdown `json:"breakdown"`
}

type RefSalary struct {
	ID            string     `json:"id"`
	Name          string     `json:"name"`
	InBaseline    bool       `json:"in_baseline"`
	IsGross       bool       `json:"is_gross"`
	CurrentAmount num        `json:"current_amount"`
	End           *date.Date `json:"end"`
	// Segments are the Salary Segments of a Gross Salary, and null for a net Salary. SegmentsError is
	// why they can't be worked out.
	Segments       []RefSegment `json:"segments"`
	SegmentsError  string       `json:"segments_error,omitempty"`
	CurrentSegment *int         `json:"current_segment"`
}

type RefBill struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	InBaseline    bool   `json:"in_baseline"`
	CurrentPeriod string `json:"current_period"`
	Monthly       num    `json:"monthly"`
	Yearly        num    `json:"yearly"`
	// ChargeError is why what a Bill of an unplanned Event would charge can't be worked out.
	ChargeError string `json:"charge_error,omitempty"`
}

type RefBillAccount struct {
	ID    string    `json:"id"`
	Name  string    `json:"name"`
	Bills []RefBill `json:"bills"`
}

type RefTypeGroup struct {
	AccountTypeID string   `json:"account_type_id"`
	TotalBalance  num      `json:"total_balance"`
	AccountIDs    []string `json:"account_ids"`
}

type RefHistoryChart struct {
	Dates  []string           `json:"dates"`
	Series []RefHistorySeries `json:"series"`
}

type RefHistorySeries struct {
	Name  string `json:"name"`
	Color string `json:"color"`
	Data  []num  `json:"data"`
}

type RefAccountChartEntry struct {
	Name     string            `json:"name"`
	Color    string            `json:"color"`
	Accounts []RefAccountChart `json:"accounts"`
}

type RefAccountChart struct {
	Name    string `json:"name"`
	Balance num    `json:"balance"`
}

type RefDashboard struct {
	NetWorth            RefNetWorth            `json:"net_worth"`
	AccountTypeGroups   []RefTypeGroup         `json:"account_type_groups"`
	AccountChart        []RefAccountChartEntry `json:"account_chart"`
	BalanceHistoryChart RefHistoryChart        `json:"balance_history_chart"`
	HasSpecialDates     bool                   `json:"has_special_dates"`
}

type RefBalanceHistory struct {
	// ByAccountType is the Balance History of each Account Type by its ID, with Uncategorized under "".
	ByAccountType map[string][]RefPoint `json:"by_account_type"`
	Total         []RefPoint            `json:"total"`
}

type RefBudgetItem struct {
	Name   string `json:"name"`
	Amount num    `json:"amount"`
	Source string `json:"source"`
	// ChartValue is the amount as the Budget chart shows it, rounded to two decimals.
	ChartValue num `json:"chart_value"`
}

type RefBudgetCategory struct {
	CategoryID string          `json:"category_id"`
	Name       string          `json:"name"`
	Color      string          `json:"color"`
	Total      num             `json:"total"`
	ChartValue num             `json:"chart_value"`
	Items      []RefBudgetItem `json:"items"`
}

type RefBudget struct {
	Categories []RefBudgetCategory `json:"categories"`
	GrandTotal num                 `json:"grand_total"`
}

type RefTransfer struct {
	From   string `json:"from_account_id"`
	To     string `json:"to_account_id"`
	Amount num    `json:"amount"`
}

type RefTransferCalculator struct {
	Day date.Date `json:"day"`
	// Charged are the Transfer Templates charged on the day whose amount is known, in the order they
	// are charged, and NeedsAmount those whose amount has to be entered, with the amount entered or 0.
	Charged     []RefAmount `json:"charged"`
	NeedsAmount []RefAmount `json:"needs_amount"`
	Ready       bool        `json:"ready"`
	Incomplete  bool        `json:"incomplete"`
	// Transfers are left out of a case with uncertain values.
	Transfers []RefTransfer `json:"transfers"`
}

type RefChartNode struct {
	Name  string `json:"name"`
	Label string `json:"label"`
	Color string `json:"color"`
}

type RefChartLink struct {
	Source string `json:"source"`
	Target string `json:"target"`
	Value  num    `json:"value"`
	Label  string `json:"label"`
}

type RefCashflows struct {
	Nodes []RefChartNode `json:"nodes"`
	Links []RefChartLink `json:"links"`
}

type RefSeries struct {
	ID       string `json:"id"`
	Balances []num  `json:"balances"`
}

type RefForecast struct {
	// Max is where the chart of the Forecast ends: the day after its last day.
	Max      date.Date   `json:"max"`
	Days     []date.Date `json:"days"`
	Accounts []RefSeries `json:"accounts"`
}

// refVerifySamples is the number of samples the recorder runs every Forecast with a second time, to
// check that its points don't depend on it.
const refVerifySamples = 137

// refForecastTolerance is how far apart, relative to their size, the points of two runs of a Forecast
// may be for it to count as reproducible.
const refForecastTolerance = 1e-12

// refOptions say how a case's expect is built.
type refOptions struct {
	// uncertain leaves out what a case with uncertain values can't reproduce: the forecast points and
	// the transfers of the Transfer Calculator.
	uncertain bool
	// verify runs every Forecast a second time with other samples and notes where they disagree.
	verify bool
}

// buildRefExpect works out the expect of a case from src on today. given holds the parameters of the
// Forecasts, and what was entered or placed when a recorded case is worked out again: without them,
// they are chosen here and can be read from the result.
func buildRefExpect(ctx context.Context, src refSource, today date.Date, given RefGiven, opts refOptions) RefExpect {
	var e RefExpect
	ucfg := uncertain.NewConfig(0, 1)

	events, eventsErr := src.events(ctx)
	base, baseErr := src.baseline(ctx)
	e.Baseline = part(func() (any, error) {
		if err := cmp.Or(eventsErr, baseErr); err != nil {
			return nil, err
		}
		b := RefBaseline{Events: []RefEvent{}, LeftOutEvents: []RefEvent{}, LeftOutAccounts: []string{}}
		placed := make(map[string]bool)
		for _, ev := range base.events {
			placed[ev.ID] = true
			b.Events = append(b.Events, RefEvent{ID: ev.ID, Name: ev.Name, Date: ev.Date})
		}
		for _, ev := range events {
			if !placed[ev.ID] {
				b.LeftOutEvents = append(b.LeftOutEvents, RefEvent{ID: ev.ID, Name: ev.Name, Date: ev.Date})
			}
		}
		for id := range base.leftOutAccounts {
			b.LeftOutAccounts = append(b.LeftOutAccounts, id)
		}
		slices.Sort(b.LeftOutAccounts)
		return b, nil
	})

	start, hasStart, startErr := src.forecastStart(ctx)
	e.ForecastStart = part(func() (any, error) {
		if startErr != nil || !hasStart {
			return nil, startErr
		}
		return start, nil
	})

	var f *forecast
	var fErr error
	func() {
		defer recoverInto(&fErr)
		f, fErr = src.forecast(ctx, nil)
	}()
	starting := make(map[string]float64)
	if fErr == nil && f.hasStart {
		func() {
			defer recoverInto(&fErr)
			for _, entity := range f.entities(ucfg, f.start) {
				starting[entity.ID] = entity.Snapshots[0].Balance.Mean()
			}
		}()
	}

	if fErr != nil {
		e.ForecastError = fErr.Error()
	}

	var accounts []AccountDetailed
	var accountsErr error
	func() {
		defer recoverInto(&accountsErr)
		accounts, accountsErr = src.accountsDetailed(ctx, today)
	}()
	e.Accounts = part(func() (any, error) {
		if accountsErr != nil {
			return nil, accountsErr
		}
		out := make([]RefAccount, 0, len(accounts))
		for _, acc := range accounts {
			a := RefAccount{ID: acc.ID, Name: acc.Name, InBaseline: baseErr == nil && !base.leftOutAccounts[acc.ID]}
			if acc.LastSnapshot != nil {
				a.CurrentBalance = ptr(num(acc.LastSnapshot.Balance.Mean()))
				a.CurrentBalanceDate = ptr(acc.LastSnapshot.Date)
			}
			if acc.GrowthModel != nil {
				a.GrowthModelID = ptr(acc.GrowthModel.ID)
				a.AnnualRate = ptr(num(acc.GrowthModel.AnnualRate.Mean()))
			}
			if balance, ok := starting[acc.ID]; ok {
				a.StartingBalance = ptr(num(balance))
			}
			out = append(out, a)
		}
		return out, nil
	})
	e.NetWorth = part(func() (any, error) {
		if accountsErr != nil {
			return nil, accountsErr
		}
		return refNetWorth(newNetWorth(accounts)), nil
	})

	e.StartupShares = part(func() (any, error) {
		if err := cmp.Or(accountsErr, baseErr); err != nil {
			return nil, err
		}
		out := []RefStartupShares{}
		var history map[string][]RefPoint
		if fErr == nil {
			history = make(map[string][]RefPoint)
			for id := range f.startupShares {
				for _, snap := range f.startupShares[id].history(ucfg, f.start, f.hasStart) {
					history[id] = append(history[id], RefPoint{Date: snap.Date, Balance: num(snap.Balance.Mean())})
				}
			}
		}
		for _, acc := range accounts {
			if acc.StartupShareAccount == nil {
				continue
			}
			summary, err := src.startupSummary(ctx, acc.ID)
			if err != nil {
				return nil, err
			}
			ss := RefStartupShares{AccountID: acc.ID, History: history[acc.ID]}
			if summary != nil {
				ss.SharesOwned, ss.TotalShares, ss.AvgPurchasePricePerShare = num(summary.SharesOwned), num(summary.TotalShares), num(summary.AvgPurchasePricePerShare)
			}
			if held, ok := base.startupShares[acc.ID]; ok {
				if balance, ok := held.balanceOn(ucfg, today); ok {
					ss.Balance = ptr(num(balance))
				}
			}
			out = append(out, ss)
		}
		return out, nil
	})

	e.Schedule = part(func() (any, error) {
		v, err := src.templatesView(ctx)
		if err != nil {
			return nil, err
		}
		schedule, err := src.schedule(ctx)
		if err != nil {
			return nil, err
		}
		s := RefSchedule{Rows: refRows(v.Rows), Monthly: []RefAmount{}, MonthlyIncome: num(v.MonthlyIncome), MonthlyExpenses: num(v.MonthlyExpenses), LeftOut: []RefLeftOut{}, Unavailable: []RefUnavailable{}}
		for _, t := range schedule.On(today).Monthly() {
			s.Monthly = append(s.Monthly, RefAmount{ID: t.ID, Amount: num(t.Amount)})
		}
		unplanned := make(map[string]bool)
		for _, ev := range events {
			unplanned[ev.ID] = !ev.Planned
		}
		for _, t := range v.LeftOut {
			reason := "account"
			if unplanned[t.EventID] {
				reason = "event"
			}
			s.LeftOut = append(s.LeftOut, RefLeftOut{RefTemplate: refTemplate(t), Reason: reason})
		}
		for _, u := range v.Unavailable {
			s.Unavailable = append(s.Unavailable, RefUnavailable{Name: u.Name, EventID: u.EventID, Source: *refSourceOf(u.Source, true), Reason: u.Reason})
		}
		return s, nil
	})

	e.Salaries = part(func() (any, error) {
		salaries, err := src.salaries(ctx)
		if err != nil {
			return nil, err
		}
		out := make([]RefSalary, 0, len(salaries))
		for _, sal := range salaries {
			s := RefSalary{ID: sal.ID, Name: sal.Name, InBaseline: sal.InBaseline(), IsGross: sal.IsGross, CurrentAmount: num(sal.CurrentAmount()), End: sal.payment().End()}
			segments, err := sal.Segments()
			if err != nil {
				s.SegmentsError = err.Error()
			} else if sal.IsGross {
				s.Segments = []RefSegment{}
				current := sal.CurrentSegment()
				for i, seg := range segments {
					bd := seg.Breakdown
					rs := RefSegment{StartDate: seg.StartDate, EndDate: seg.EndDate, NetSalary: num(seg.NetSalary.Mean()), Breakdown: RefBreakdown{
						GrossMonthly: num(bd.GrossMonthly), VacationSupplement: num(bd.VacationSupplement), SickPayDeduction: num(bd.SickPayDeduction),
						VABDeduction: num(bd.VABDeduction), PartialParentalDeduction: num(bd.PartialParentalDeduction), AdjustedGross: num(bd.AdjustedGross),
						Tax: num(bd.Tax), NetMonthly: num(bd.NetMonthly), IsFullParentalLeave: bd.IsFullParentalLeave, FKSjukCompensation: num(bd.FKSjukCompensation),
						PensionContribution: numPtr(bd.PensionContribution),
					}}
					if seg.PensionContribution != nil {
						rs.PensionContribution = ptr(num(seg.PensionContribution.Mean()))
					}
					if current != nil && current.StartDate == seg.StartDate {
						s.CurrentSegment = ptr(i)
					}
					s.Segments = append(s.Segments, rs)
				}
			}
			out = append(out, s)
		}
		return out, nil
	})

	e.Bills = part(func() (any, error) {
		billAccounts, err := src.billAccounts(ctx)
		if err != nil {
			return nil, err
		}
		out := make([]RefBillAccount, 0, len(billAccounts))
		for _, ba := range billAccounts {
			rba := RefBillAccount{ID: ba.ID, Name: ba.Name, Bills: []RefBill{}}
			for _, b := range ba.Bills {
				rb := RefBill{ID: b.ID, Name: b.Name, InBaseline: b.InBaseline(), CurrentPeriod: b.CurrentPeriod(), Monthly: num(b.CurrentAmount()), Yearly: num(b.YearlyAmount())}
				if err := b.ChargeError(); err != nil {
					rb.ChargeError = err.Error()
				}
				rba.Bills = append(rba.Bills, rb)
			}
			out = append(out, rba)
		}
		return out, nil
	})

	e.Dashboard = part(func() (any, error) {
		v, err := src.dashboard(ctx)
		if err != nil {
			return nil, err
		}
		d := RefDashboard{NetWorth: refNetWorth(v.NetWorth), AccountTypeGroups: []RefTypeGroup{}, AccountChart: []RefAccountChartEntry{}, HasSpecialDates: v.HasSpecialDates}
		// pefigo sorts the groups by their total with a sort that isn't stable, over a map: groups
		// with the same total come in any order. Here those are by Account Type ID.
		groups := slices.Clone(v.AccountTypeGroups)
		slices.SortStableFunc(groups, func(a, b AccountTypeGroup) int {
			return cmp.Or(cmp.Compare(b.TotalBalance, a.TotalBalance), cmp.Compare(a.AccountType.ID, b.AccountType.ID))
		})
		for _, g := range groups {
			rg := RefTypeGroup{AccountTypeID: g.AccountType.ID, TotalBalance: num(g.TotalBalance)}
			for _, acc := range g.Accounts {
				rg.AccountIDs = append(rg.AccountIDs, acc.ID)
			}
			d.AccountTypeGroups = append(d.AccountTypeGroups, rg)
		}
		for _, entry := range buildAccountChartData(groups) {
			re := RefAccountChartEntry{Name: entry.Name, Color: entry.Color, Accounts: []RefAccountChart{}}
			for _, acc := range entry.Accounts {
				re.Accounts = append(re.Accounts, RefAccountChart{Name: acc.Name, Balance: num(acc.Balance)})
			}
			d.AccountChart = append(d.AccountChart, re)
		}
		d.BalanceHistoryChart = RefHistoryChart{Dates: append([]string{}, v.BalanceHistoryChart.Dates...), Series: []RefHistorySeries{}}
		for _, s := range v.BalanceHistoryChart.Series {
			d.BalanceHistoryChart.Series = append(d.BalanceHistoryChart.Series, RefHistorySeries{Name: s.Name, Color: s.Color, Data: nums(s.Data)})
		}
		return d, nil
	})

	e.BalanceHistory = part(func() (any, error) {
		history, err := src.history(ctx, today)
		if err != nil {
			return nil, err
		}
		h := RefBalanceHistory{ByAccountType: make(map[string][]RefPoint, len(history)), Total: []RefPoint{}}
		for typeID, points := range history {
			for _, p := range points {
				h.ByAccountType[typeID] = append(h.ByAccountType[typeID], RefPoint{Date: p.Date, Balance: num(p.Balance)})
			}
		}
		for _, p := range totalBalanceHistory(history) {
			h.Total = append(h.Total, RefPoint{Date: p.Date, Balance: num(p.Balance)})
		}
		return h, nil
	})

	e.Budget = part(func() (any, error) {
		v, err := src.budget(ctx)
		if err != nil {
			return nil, err
		}
		return refBudget(v)
	})

	calculator := func(day date.Date, entered map[string]num, withTransfers bool) (any, *TransfersView) {
		var view *TransfersView
		var amounts map[string]float64
		if entered != nil {
			amounts = make(map[string]float64, len(entered))
			for id, amount := range entered {
				amounts[id] = float64(amount)
			}
		}
		return part(func() (any, error) {
			v, err := src.transfersView(ctx, day, amounts)
			if err != nil {
				return nil, err
			}
			view = v
			c := RefTransferCalculator{Day: v.Day, Charged: []RefAmount{}, NeedsAmount: []RefAmount{}, Ready: v.TransfersReady, Incomplete: v.IncompleteTransfers}
			for _, t := range v.TransferTemplates {
				c.Charged = append(c.Charged, RefAmount{ID: t.ID, Amount: num(t.Amount)})
			}
			for _, t := range v.TransferTemplatesThatNeedAmount {
				c.NeedsAmount = append(c.NeedsAmount, RefAmount{ID: t.ID, Amount: num(t.Amount)})
			}
			if withTransfers {
				c.Transfers = []RefTransfer{}
				for _, t := range v.Transfers {
					c.Transfers = append(c.Transfers, RefTransfer{From: t.FromAccountID, To: t.ToAccountID, Amount: num(t.Amount)})
				}
			}
			return c, nil
		}), view
	}
	// needed are the means of the amounts the Transfer Calculator needs entered: what is entered here.
	needed := func(view *TransfersView) map[string]num {
		amounts := make(map[string]num)
		for _, t := range view.TransferTemplatesThatNeedAmount {
			amounts[t.ID] = num(t.AmountFixed.Mean())
		}
		return amounts
	}
	var view *TransfersView
	e.TransferCalculator, view = calculator(today, nil, !opts.uncertain)
	if view != nil && len(view.TransferTemplatesThatNeedAmount) > 0 {
		// With every amount it needs entered, the Transfer Calculator charges the day's transfers.
		if e.transferAmounts = given.TransferAmounts; e.transferAmounts == nil {
			e.transferAmounts = needed(view)
		}
		e.TransferCalcEntered, _ = calculator(today, e.transferAmounts, !opts.uncertain)
	}
	// The Transfer Calculator on other days: those refTransferDays chooses, with every amount entered.
	if !opts.uncertain {
		e.transferDays = given.TransferDays
		if e.transferDays == nil {
			// A stored pattern that can't be read panics in pefigo: then no days are asked for.
			var days []date.Date
			func() {
				var err error
				defer recoverInto(&err)
				schedule, err := src.schedule(ctx)
				if err == nil {
					days = refTransferDays(schedule, today)
				}
			}()
			for _, day := range days {
				if _, view := calculator(day, nil, false); view != nil {
					e.transferDays = append(e.transferDays, RefTransferDay{Day: day, Amounts: needed(view)})
				}
			}
		}
		for _, day := range e.transferDays {
			result, _ := calculator(day.Day, day.Amounts, true)
			e.TransferCalcDays = append(e.TransferCalcDays, result)
		}
	}

	e.Cashflows = make(map[string]any)
	for name, groupBy := range map[string]TransferChartGroupBy{"by_account": GroupByAccount, "by_account_type": GroupByAccountType} {
		e.Cashflows[name] = part(func() (any, error) {
			data, err := src.transferChart(ctx, groupBy)
			if err != nil {
				return nil, err
			}
			c := RefCashflows{Nodes: []RefChartNode{}, Links: []RefChartLink{}}
			for _, node := range data.Data {
				n := RefChartNode{Name: node.Name, Label: node.Label}
				if node.ItemStyle != nil {
					n.Color = node.ItemStyle.Color
				}
				c.Nodes = append(c.Nodes, n)
			}
			if groupBy == GroupByAccountType {
				// pefigo lists the Account Types from a map, in any order, before Income and Expenses,
				// and leaves out what no link uses. Here the Account Types are by name and color.
				n := len(c.Nodes)
				if n > 0 && c.Nodes[n-1] == (RefChartNode{Name: "Expenses", Label: "Expenses", Color: "#D32F2F"}) {
					n--
				}
				if n > 0 && c.Nodes[n-1] == (RefChartNode{Name: "Income", Label: "Income", Color: "#388E3C"}) {
					n--
				}
				types := c.Nodes[:n]
				slices.SortStableFunc(types, func(a, b RefChartNode) int {
					return cmp.Or(cmp.Compare(a.Name, b.Name), cmp.Compare(a.Color, b.Color))
				})
			}
			for _, link := range data.Links {
				c.Links = append(c.Links, RefChartLink{Source: link.Source, Target: link.Target, Value: num(link.Value), Label: link.Label})
			}
			return c, nil
		})
	}

	if !opts.uncertain {
		e.Forecasts = make(map[string]any)
		for _, name := range slices.Sorted(mapKeys(given.Forecasts)) {
			params := given.Forecasts[name]
			if name == "placed" {
				if len(events) == 0 {
					continue
				}
				if params.Placements == nil {
					params.Placements = refPlacements(events)
				}
				e.placements = params.Placements
			}
			var first *RefForecast
			e.Forecasts[name] = part(func() (any, error) {
				run, err := runRefForecast(ctx, src, params.predictionParams(params.Samples))
				first = run
				return run, err
			})
			if opts.verify && first != nil {
				second, err := runRefForecast(ctx, src, params.predictionParams(refVerifySamples))
				if err != nil {
					e.forecastDisagreement = append(e.forecastDisagreement, fmt.Sprintf("%s: the second run failed: %v", name, err))
				} else if diff := first.differsFrom(second); diff != "" {
					e.forecastDisagreement = append(e.forecastDisagreement, name+": "+diff)
				}
			}
		}
	}
	return e
}

func mapKeys[K comparable, V any](m map[K]V) func(yield func(K) bool) {
	return func(yield func(K) bool) {
		for k := range m {
			if !yield(k) {
				return
			}
		}
	}
}

// part is what work gives, or the RefError of its error or panic. pefigo panics on some stored data,
// such as a recurrence that isn't a date pattern.
func part(work func() (any, error)) (result any) {
	var err error
	func() {
		defer recoverInto(&err)
		result, err = work()
	}()
	if err != nil {
		return RefError{Error: err.Error()}
	}
	return result
}

func recoverInto(err *error) {
	if r := recover(); r != nil {
		*err = fmt.Errorf("panic: %v", r)
	}
}

func refNetWorth(nw NetWorth) RefNetWorth {
	return RefNetWorth{Total: num(nw.Total), Assets: num(nw.Assets), Liabilities: num(nw.Liabilities)}
}

func refSourceOf(s TransferTemplateSource, always bool) *RefSource {
	if !s.IsGenerated() && !always {
		return nil
	}
	return &RefSource{Type: s.Type, EntityID: s.EntityID, Label: s.Label, BillAccountID: s.BillAccountID, BillAccountName: s.BillAccountName}
}

func refTemplate(t TransferTemplate) RefTemplate {
	return RefTemplate{
		ID: t.ID, Name: t.Name, FromAccountID: t.FromAccountID, ToAccountID: t.ToAccountID, AmountType: t.AmountType,
		AmountFixed: num(t.AmountFixed.Mean()), AmountPercent: num(t.AmountPercent), Priority: t.Priority, Recurrence: string(t.Recurrence),
		StartDate: t.StartDate, EndDate: t.EndDate, Enabled: t.Enabled, CategoryID: t.BudgetCategoryID, EventID: t.EventID,
		Source: refSourceOf(t.Source, false),
	}
}

func refRows(rows []TransferScheduleRow) []RefRow {
	out := make([]RefRow, 0, len(rows))
	for _, row := range rows {
		r := RefRow{RefTemplate: refTemplate(row.TransferTemplate), Amount: num(row.Amount), State: string(row.ActiveState())}
		if row.IsGroup() {
			r.Members = refRows(row.Members)
		}
		out = append(out, r)
	}
	return out
}

// refBudget is the Budget with its lists in an order that doesn't depend on chance. pefigo sorts the
// categories by total and the items by amount with a sort that isn't stable, the categories over a map:
// equal ones come in any order. Here equal categories are by ID, and equal items by name and source.
// pefigo adds up the grand total in the map's order too, which can change its last digit: here it is
// the totals added in the order they are listed.
func refBudget(v *BudgetView) (RefBudget, error) {
	b := RefBudget{Categories: []RefBudgetCategory{}}
	for _, group := range v.Categories {
		c := RefBudgetCategory{CategoryID: group.Category.ID, Name: group.Category.Name, Color: "#999999", Total: num(group.Total), ChartValue: num(math.Round(group.Total*100) / 100), Items: []RefBudgetItem{}}
		if group.Category.Color != nil {
			c.Color = *group.Category.Color
		}
		for _, item := range group.Items {
			c.Items = append(c.Items, RefBudgetItem{Name: item.Name, Amount: num(item.Amount), Source: item.Source, ChartValue: num(math.Round(item.Amount*100) / 100)})
		}
		slices.SortStableFunc(c.Items, func(a, b RefBudgetItem) int {
			return cmp.Or(cmp.Compare(b.Amount, a.Amount), cmp.Compare(a.Name, b.Name), cmp.Compare(a.Source, b.Source))
		})
		b.Categories = append(b.Categories, c)
	}
	slices.SortStableFunc(b.Categories, func(a, c RefBudgetCategory) int {
		return cmp.Or(cmp.Compare(c.Total, a.Total), cmp.Compare(a.CategoryID, c.CategoryID))
	})
	var total float64
	for _, c := range b.Categories {
		total += float64(c.Total)
	}
	if diff := math.Abs(total - v.GrandTotal); diff > 1e-9*math.Max(1, math.Abs(total)) {
		return b, fmt.Errorf("the budget's grand total %v is not the sum of its categories %v", v.GrandTotal, total)
	}
	b.GrandTotal = num(total)
	// The chart holds the same categories and items, rounded: check that, as it isn't written apart.
	if len(v.ChartData) != len(v.Categories) {
		return b, fmt.Errorf("the budget chart has %d entries for %d categories", len(v.ChartData), len(v.Categories))
	}
	for i, entry := range v.ChartData {
		group := v.Categories[i]
		if entry.Name != group.Category.Name || entry.Value != math.Round(group.Total*100)/100 || len(entry.Items) != len(group.Items) {
			return b, fmt.Errorf("the budget chart entry %d is not category %s", i, group.Category.ID)
		}
		for j, item := range entry.Items {
			if item.Name != group.Items[j].Name || item.Value != math.Round(group.Items[j].Amount*100)/100 {
				return b, fmt.Errorf("the budget chart item %d of %s is not its item", j, group.Category.ID)
			}
		}
	}
	return b, nil
}

// refTransferDays are the other days the Transfer Calculator is asked for: of the 45 days after today,
// the two on which the most Transfer Templates are charged, first those with an amount that has to be
// entered, since the calculator only works out transfers on such a day. Of days with as many, the
// earlier one. They are in order of date. Days without a charge are not asked for.
func refTransferDays(schedule *TransferSchedule, today date.Date) []date.Date {
	if schedule == nil {
		return nil
	}
	type busy struct {
		day     date.Date
		charged int
		needs   bool
	}
	var days []busy
	for day := today.Add(date.Day); day <= today.Add(45*date.Day); day = day.Add(date.Day) {
		b := busy{day: day}
		for _, t := range schedule.On(day).Charged() {
			b.charged++
			if t.AmountType == TransferAmountFixed && t.AmountFixed.Distribution != uncertain.DistFixed {
				b.needs = true
			}
		}
		if b.charged > 0 {
			days = append(days, b)
		}
	}
	slices.SortStableFunc(days, func(a, b busy) int {
		if a.needs != b.needs {
			if a.needs {
				return -1
			}
			return 1
		}
		return cmp.Compare(b.charged, a.charged)
	})
	var chosen []date.Date
	for _, b := range days[:min(2, len(days))] {
		chosen = append(chosen, b.day)
	}
	slices.Sort(chosen)
	return chosen
}

// refPlacements are the placements of the "placed" Forecast, chosen so that some Events move and some
// are left out. By ID, the first Event is moved 45 days later, the second is left out, the third is
// moved 20 days earlier, and the fourth is placed at its own date, which plans an unplanned Event; and
// so on for the Events after those.
func refPlacements(events []Event) map[string]RefPlacement {
	sorted := slices.Clone(events)
	slices.SortFunc(sorted, func(a, b Event) int { return cmp.Compare(a.ID, b.ID) })
	placements := make(map[string]RefPlacement, len(sorted))
	for i, ev := range sorted {
		switch i % 4 {
		case 0:
			placements[ev.ID] = RefPlacement{Date: ptr(ev.Date.Add(45))}
		case 1:
			placements[ev.ID] = RefPlacement{LeftOut: true}
		case 2:
			placements[ev.ID] = RefPlacement{Date: ptr(ev.Date.Add(-20))}
		case 3:
			placements[ev.ID] = RefPlacement{Date: ptr(ev.Date)}
		}
	}
	return placements
}

// refForecastCollector receives a Forecast grouped by account.
type refForecastCollector struct {
	forecast RefForecast
	index    map[string]int
}

func (c *refForecastCollector) Setup(ev PredictionSetupEvent) error {
	c.forecast = RefForecast{Max: ev.Max, Days: []date.Date{}, Accounts: make([]RefSeries, len(ev.Entities))}
	c.index = make(map[string]int, len(ev.Entities))
	for i, entity := range ev.Entities {
		c.forecast.Accounts[i] = RefSeries{ID: entity.ID, Balances: []num{}}
		c.index[entity.ID] = i
	}
	return nil
}

func (c *refForecastCollector) Snapshot(p PredictionBalanceSnapshot) error {
	if n := len(c.forecast.Days); n == 0 || c.forecast.Days[n-1] != p.Day {
		c.forecast.Days = append(c.forecast.Days, p.Day)
	}
	i, ok := c.index[p.ID]
	if !ok {
		return fmt.Errorf("a point of %s, which isn't in the setup", p.ID)
	}
	c.forecast.Accounts[i].Balances = append(c.forecast.Accounts[i].Balances, num(p.Balance))
	return nil
}

func (c *refForecastCollector) Close() error { return nil }

func runRefForecast(ctx context.Context, src refSource, params PredictionParams) (*RefForecast, error) {
	var c refForecastCollector
	if err := src.predict(ctx, &c, params); err != nil {
		return nil, err
	}
	for _, s := range c.forecast.Accounts {
		if len(s.Balances) != len(c.forecast.Days) {
			return nil, fmt.Errorf("account %s has %d points on %d days", s.ID, len(s.Balances), len(c.forecast.Days))
		}
	}
	return &c.forecast, nil
}

// differsFrom says where the points of two runs of one Forecast are further apart than
// refForecastTolerance, or "" when they agree.
func (f *RefForecast) differsFrom(other *RefForecast) string {
	if f.Max != other.Max || !slices.Equal(f.Days, other.Days) || len(f.Accounts) != len(other.Accounts) {
		return "the days or accounts differ"
	}
	var diffs []string
	for i, s := range f.Accounts {
		o := other.Accounts[i]
		if s.ID != o.ID || len(s.Balances) != len(o.Balances) {
			return "the accounts differ"
		}
		for j := range s.Balances {
			a, b := float64(s.Balances[j]), float64(o.Balances[j])
			if a == b || (math.IsNaN(a) && math.IsNaN(b)) {
				continue
			}
			if !(math.Abs(a-b) <= refForecastTolerance*math.Max(math.Abs(a), math.Abs(b))) {
				diffs = append(diffs, fmt.Sprintf("%s on %s: %v and %v", s.ID, f.Days[j], a, b))
				break
			}
		}
	}
	return strings.Join(diffs, "; ")
}
