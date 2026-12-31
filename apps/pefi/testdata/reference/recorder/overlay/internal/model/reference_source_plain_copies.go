package model

// This file is part of the pefi reference recorder, not of pefigo. Five Service methods work out
// their result in the same function that reads the database. The recorder may not change them, so the
// part of each that comes after the reading is copied here word for word, for the plain entry point
// (reference_source_plain.go). The test that compares the plain entry point with the Service on every
// recorded case is what shows the copies are still the same as the originals.

import (
	"context"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"

	"github.com/SimonSchneider/goslu/date"
	finance2 "github.com/SimonSchneider/pefigo/pkg/finance"
	"github.com/SimonSchneider/pefigo/pkg/uncertain"
)

// plainBudgetView is Service.GetBudgetData (budget.go) from "categoriesByID := ..." on.
func plainBudgetView(today date.Date, schedule *TransferSchedule, budgetAccounts []AccountDetailed, allCategories []TransferTemplateCategory) (*BudgetView, error) {
	categoriesByID := make(map[string]TransferTemplateCategory)
	for _, c := range allCategories {
		categoriesByID[c.ID] = c
	}

	groupMap := make(map[string]*BudgetCategoryGroup)

	for _, t := range schedule.On(today).Monthly() {
		if t.BudgetCategoryID == nil {
			continue
		}
		amount := math.Abs(t.Amount)
		if amount == 0 {
			continue
		}
		catID := *t.BudgetCategoryID
		group := getOrCreateGroup(groupMap, catID, categoriesByID)
		group.Items = append(group.Items, BudgetItem{
			Name:   t.Name,
			Amount: amount,
			Source: "transfer",
		})
		group.Total += amount
	}

	for _, acc := range budgetAccounts {
		if acc.BudgetCategoryID == nil || acc.GrowthModel == nil {
			continue
		}
		balance := 0.0
		if acc.LastSnapshot != nil {
			balance = acc.LastSnapshot.Balance.Mean()
		}
		annualRate := acc.GrowthModel.AnnualRate.Mean()
		monthlyInterest := math.Abs(balance * annualRate / 12.0)
		if monthlyInterest == 0 {
			continue
		}
		catID := *acc.BudgetCategoryID
		group := getOrCreateGroup(groupMap, catID, categoriesByID)
		group.Items = append(group.Items, BudgetItem{
			Name:   acc.Name + " (interest)",
			Amount: monthlyInterest,
			Source: "interest",
		})
		group.Total += monthlyInterest
	}

	categories := make([]BudgetCategoryGroup, 0, len(groupMap))
	grandTotal := 0.0
	for _, group := range groupMap {
		categories = append(categories, *group)
		grandTotal += group.Total
	}
	for i := range categories {
		sort.Slice(categories[i].Items, func(a, b int) bool {
			return categories[i].Items[a].Amount > categories[i].Items[b].Amount
		})
	}
	sort.Slice(categories, func(i, j int) bool {
		return categories[i].Total > categories[j].Total
	})

	chartEntries := make([]BudgetChartEntry, 0, len(categories))
	for _, cat := range categories {
		color := "#999999"
		if cat.Category.Color != nil {
			color = *cat.Category.Color
		}
		items := make([]BudgetChartItem, 0, len(cat.Items))
		for _, item := range cat.Items {
			items = append(items, BudgetChartItem{
				Name:  item.Name,
				Value: math.Round(item.Amount*100) / 100,
			})
		}
		chartEntries = append(chartEntries, BudgetChartEntry{
			Name:  cat.Category.Name,
			Value: math.Round(cat.Total*100) / 100,
			Color: color,
			Items: items,
		})
	}
	return &BudgetView{
		Categories: categories,
		GrandTotal: grandTotal,
		ChartData:  chartEntries,
	}, nil
}

// plainBalanceHistory is Service.balanceHistory (balance_history.go) from "type accountType" on.
func plainBalanceHistory(recorded []recordedBalance) (map[string][]BalancePoint, error) {
	type accountType struct {
		accounts []string // in the order they were first recorded, so every sum adds up the same way
		latest   map[string]float64
	}
	types := make(map[string]*accountType)
	history := make(map[string][]BalancePoint)
	for _, r := range recorded {
		at, ok := types[r.typeID]
		if !ok {
			at = &accountType{latest: make(map[string]float64)}
			types[r.typeID] = at
		}
		if _, ok := at.latest[r.accountID]; !ok {
			at.accounts = append(at.accounts, r.accountID)
		}
		at.latest[r.accountID] = r.balance
		var sum float64
		for _, id := range at.accounts {
			sum += at.latest[id]
		}
		points := history[r.typeID]
		if n := len(points); n > 0 && points[n-1].Date == r.day {
			points[n-1].Balance = sum
		} else {
			history[r.typeID] = append(points, BalancePoint{Date: r.day, Balance: sum})
		}
	}
	return history, nil
}

// plainBalanceHistoryChart is Service.buildBalanceHistoryChart (dashboard.go) from
// "const balanceHistoryMaxBars" on.
func plainBalanceHistoryChart(history map[string][]BalancePoint, accountTypes []AccountType) (BalanceHistoryChartData, error) {
	const balanceHistoryMaxBars = 24
	days := downsampleDates(balanceHistoryDays(history), balanceHistoryMaxBars)
	dateLabels := make([]string, len(days))
	for i, d := range days {
		dateLabels[i] = d.String()
	}
	series := make([]BalanceHistorySeries, 0)
	for _, at := range append(slices.Clone(accountTypes), uncategorized) {
		data := balancesAsOf(history[at.ID], days)
		hasAny := false
		for i, v := range data {
			data[i] = math.Round(v*100) / 100
			hasAny = hasAny || v != 0
		}
		if !hasAny {
			continue
		}
		color := at.Color
		if color == "" {
			color = "#999999"
		}
		series = append(series, BalanceHistorySeries{Name: at.Name, Color: color, Data: data})
	}
	return BalanceHistoryChartData{
		Dates:  dateLabels,
		Series: series,
	}, nil
}

// plainTransfersView is Service.ComputeTransfersView (transfers.go) from "view.TransfersReady = false"
// on. The Service seeds its random numbers from the clock; here the seed is 0.
func plainTransfersView(ctx context.Context, f *forecast, day date.Date, amounts map[string]float64) (*TransfersView, error) {
	view := &TransfersView{Day: day}
	view.TransfersReady = false
	for _, t := range f.schedule.On(day).Charged() {
		if t.AmountType == TransferAmountFixed && t.AmountFixed.Distribution != uncertain.DistFixed {
			amount, ok := amounts[t.ID]
			if ok {
				view.TransfersReady = true
			}
			t.Amount = amount
			view.TransferTemplatesThatNeedAmount = append(view.TransferTemplatesThatNeedAmount, t)
		} else {
			view.TransferTemplates = append(view.TransferTemplates, t)
		}
	}
	if view.TransfersReady {
		ucfg := uncertain.NewConfig(0, 1)
		view.Accounts = KeyBy(f.accounts, func(a Account) string { return a.ID })
		transfers := make([]finance2.TransferTemplate, 0, len(view.TransferTemplatesThatNeedAmount)+len(view.TransferTemplates))
		for _, t := range view.TransferTemplatesThatNeedAmount {
			ft := t.TransferTemplate.ToFinanceTransferTemplate()
			ft.AmountFixed.Amount = uncertain.NewFixed(t.Amount)
			transfers = append(transfers, ft)
		}
		for _, t := range view.TransferTemplates {
			transfers = append(transfers, t.ToFinanceTransferTemplate())
		}

		transferRecorder := finance2.TransferRecorderFunc(func(sourceAccountID, destinationAccountID string, transferDay date.Date, amount uncertain.Value) error {
			if amount.Distribution != uncertain.DistFixed {
				view.IncompleteTransfers = true
				return nil
			}
			view.Transfers = append(view.Transfers, Transfer{
				FromAccountID: sourceAccountID,
				ToAccountID:   destinationAccountID,
				Amount:        amount.Fixed.Value,
			})
			return nil
		})
		// Only day's Transfers are charged: the Forecast isn't run up to day.
		if err := finance2.RunForecast(ctx, ucfg, day, day.Add(date.Day), date.Cron(day.String()), f.entities(ucfg, day), transfers, finance2.CompositeRecorder{TransferRecorder: transferRecorder}); err != nil {
			return nil, fmt.Errorf("charging the transfers on %s: %w", day, err)
		}
	}
	view.Transfers = SimplifyTransfers(view.Transfers)
	return view, nil
}

// plainTransferChart is Service.GetTransferChartData (transfers.go) from "accountTypesById := ..." on,
// with today given.
func plainTransferChart(schedule *TransferSchedule, accounts []Account, accountTypes []AccountType, groupBy TransferChartGroupBy, today date.Date) (*TransferChartDataEnvelope, error) {
	accountTypesById := KeyBy(accountTypes, func(a AccountType) string { return a.ID })

	accountsById := KeyBy(accounts, func(a Account) string { return a.ID })

	if groupBy == GroupByAccountType {
		for _, a := range accounts {
			if a.TypeID == "" {
				accountTypesById[""] = uncategorized
				break
			}
		}
	}

	var chartData []TransferChartDataNode
	var accountToNodeName map[string]string

	if groupBy == GroupByAccountType {
		accountTypeSet := make(map[string]AccountType)
		for _, a := range accounts {
			typeID := a.TypeID
			if at, exists := accountTypesById[typeID]; exists {
				accountTypeSet[typeID] = at
			} else {
				accountTypeSet[""] = uncategorized
			}
		}

		chartData = make([]TransferChartDataNode, 0, len(accountTypeSet))
		for _, at := range accountTypeSet {
			chartData = append(chartData, TransferChartDataNode{
				Name:      at.Name,
				Label:     at.Name,
				ItemStyle: newNodeStyle(at.Color),
			})
		}

		accountToNodeName = make(map[string]string, len(accounts))
		for _, a := range accounts {
			typeID := a.TypeID
			if at, exists := accountTypesById[typeID]; exists {
				accountToNodeName[a.ID] = at.Name
			} else {
				accountToNodeName[a.ID] = uncategorized.Name
			}
		}
	} else {
		chartData = make([]TransferChartDataNode, 0, len(accounts))
		for _, a := range accounts {
			typeID := a.TypeID
			at, exists := accountTypesById[typeID]
			if !exists {
				at = uncategorized
			}
			chartData = append(chartData, TransferChartDataNode{
				Name:      a.Name,
				Label:     a.Name,
				ItemStyle: newNodeStyle(at.Color),
			})
		}

		accountToNodeName = make(map[string]string, len(accounts))
		for _, a := range accounts {
			accountToNodeName[a.ID] = a.Name
		}
	}

	chartData = append(chartData, TransferChartDataNode{Name: "Income", Label: "Income", ItemStyle: newNodeStyle("#388E3C")})
	chartData = append(chartData, TransferChartDataNode{Name: "Expenses", Label: "Expenses", ItemStyle: newNodeStyle("#D32F2F")})

	type LinkKey struct {
		Source string
		Target string
	}
	aggregatedLinks := make(map[LinkKey]struct {
		Value float64
		Label string
	})

	for _, t := range schedule.On(today).Monthly() {
		if strings.Contains(string(t.Name), "Matkort") {
			continue
		}
		if t.Amount > 0 {
			var source, target string
			if t.FromAccountID == "" {
				source = "Income"
			} else {
				if nodeName, exists := accountToNodeName[t.FromAccountID]; exists {
					source = nodeName
				} else {
					if acc, exists := accountsById[t.FromAccountID]; exists {
						source = acc.Name
					}
				}
			}
			if t.ToAccountID == "" {
				target = "Expenses"
			} else {
				if nodeName, exists := accountToNodeName[t.ToAccountID]; exists {
					target = nodeName
				} else {
					if acc, exists := accountsById[t.ToAccountID]; exists {
						target = acc.Name
					}
				}
			}

			if source == "" || target == "" || source == target {
				continue
			}

			key := LinkKey{Source: source, Target: target}
			if existing, exists := aggregatedLinks[key]; exists {
				aggregatedLinks[key] = struct {
					Value float64
					Label string
				}{
					Value: existing.Value + t.Amount,
					Label: existing.Label + ", " + t.Name,
				}
			} else {
				aggregatedLinks[key] = struct {
					Value float64
					Label string
				}{
					Value: t.Amount,
					Label: t.Name,
				}
			}
		}
	}

	chartLinks := make([]TransferChartLink, 0, len(aggregatedLinks))
	for key, info := range aggregatedLinks {
		if key.Source != key.Target && info.Value > 0 {
			chartLinks = append(chartLinks, TransferChartLink{
				Source: key.Source,
				Target: key.Target,
				Value:  info.Value,
				Label:  info.Label,
			})
		}
	}

	chartLinks = SimplifyChartLinks(chartLinks)

	finalChartData := make([]TransferChartDataNode, 0, len(chartData))
	for _, node := range chartData {
		for _, edge := range chartLinks {
			if edge.Source == node.Name || edge.Target == node.Name {
				finalChartData = append(finalChartData, node)
				break
			}
		}
	}

	return &TransferChartDataEnvelope{
		Data:  finalChartData,
		Links: chartLinks,
	}, nil
}
