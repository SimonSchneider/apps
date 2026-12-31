package model

// This file is part of the pefi reference recorder, not of pefigo.

import (
	"context"

	"github.com/SimonSchneider/goslu/date"
)

// dbRefSource gives the reference what the database-backed Service works out: the truth.
type dbRefSource struct {
	s *Service
}

func (d dbRefSource) events(ctx context.Context) ([]Event, error) { return d.s.ListEvents(ctx) }

func (d dbRefSource) forecastStart(ctx context.Context) (date.Date, bool, error) {
	return d.s.loadForecastStart(ctx)
}

func (d dbRefSource) forecast(ctx context.Context, placements EventPlacements) (*forecast, error) {
	return d.s.loadForecast(ctx, placements)
}

func (d dbRefSource) baseline(ctx context.Context) (*plans, error) {
	return d.s.placeEvents(ctx, nil)
}

func (d dbRefSource) accountsDetailed(ctx context.Context, today date.Date) ([]AccountDetailed, error) {
	return d.s.ListAccountsDetailed(ctx, today)
}

func (d dbRefSource) startupSummary(ctx context.Context, accountID string) (*DerivedStartupShareSummary, error) {
	v, err := d.s.GetAccountEditPageData(ctx, accountID, nil)
	if err != nil {
		return nil, err
	}
	return v.DerivedStartupShareSummary, nil
}

func (d dbRefSource) templatesView(ctx context.Context) (*TransferTemplatesView, error) {
	return d.s.GetTransferTemplatesPageData(ctx)
}

func (d dbRefSource) schedule(ctx context.Context) (*TransferSchedule, error) {
	return d.s.TransferSchedule(ctx)
}

func (d dbRefSource) salaries(ctx context.Context) ([]Salary, error) {
	v, err := d.s.GetSalariesPageData(ctx)
	if err != nil {
		return nil, err
	}
	return v.Salaries, nil
}

func (d dbRefSource) billAccounts(ctx context.Context) ([]BillAccount, error) {
	v, err := d.s.GetBillAccountsPageData(ctx)
	if err != nil {
		return nil, err
	}
	return v.BillAccounts, nil
}

func (d dbRefSource) dashboard(ctx context.Context) (*DashboardView, error) {
	return d.s.GetDashboardData(ctx)
}

func (d dbRefSource) budget(ctx context.Context) (*BudgetView, error) {
	return d.s.GetBudgetData(ctx)
}

func (d dbRefSource) history(ctx context.Context, today date.Date) (map[string][]BalancePoint, error) {
	return d.s.balanceHistory(ctx, today)
}

func (d dbRefSource) transfersView(ctx context.Context, day date.Date, amounts map[string]float64) (*TransfersView, error) {
	return d.s.ComputeTransfersView(ctx, day, amounts)
}

func (d dbRefSource) transferChart(ctx context.Context, groupBy TransferChartGroupBy) (*TransferChartDataEnvelope, error) {
	return d.s.GetTransferChartData(ctx, groupBy)
}

func (d dbRefSource) predict(ctx context.Context, h PredictionEventHandler, params PredictionParams) error {
	return d.s.RunPrediction(ctx, h, params)
}
