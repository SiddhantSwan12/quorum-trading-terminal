// The TradingAgents pipeline as the terminal shows it, and the sample runs used when no server is
// connected. Stage keys map one-to-one onto fields of TradingAgents' AgentState
// (tradingagents/agents/state.py), so a live run from server/app.py fills the same slots.

export const RATINGS = ['Buy', 'Overweight', 'Hold', 'Underweight', 'Sell'];

export const STAGES = [
  { group: 'Analysts', items: [
    { key: 'market_report', name: 'Market', role: 'Market Analyst', about: 'Price action and indicators' },
    { key: 'sentiment_report', name: 'Sentiment', role: 'Sentiment Analyst', about: 'StockTwits, Reddit and headlines' },
    { key: 'news_report', name: 'News', role: 'News Analyst', about: 'Company and macro news' },
    { key: 'fundamentals_report', name: 'Fundamentals', role: 'Fundamentals Analyst', about: 'Filings and ratios' },
  ] },
  { group: 'Research debate', items: [
    { key: 'bull_history', name: 'Bull', role: 'Bull Researcher', about: 'The case for owning it' },
    { key: 'bear_history', name: 'Bear', role: 'Bear Researcher', about: 'The case against' },
    { key: 'investment_plan', name: 'Manager', role: 'Research Manager', about: 'Judges the debate' },
  ] },
  { group: 'Trader', items: [
    { key: 'trader_investment_plan', name: 'Trader', role: 'Trader', about: 'Sizes and times the trade' },
  ] },
  { group: 'Risk debate', items: [
    { key: 'aggressive_history', name: 'Aggressive', role: 'Aggressive Analyst', about: 'Argues for more risk' },
    { key: 'neutral_history', name: 'Neutral', role: 'Neutral Analyst', about: 'Weighs both sides' },
    { key: 'conservative_history', name: 'Conservative', role: 'Conservative Analyst', about: 'Argues for less risk' },
  ] },
  { group: 'Decision', items: [
    { key: 'final_trade_decision', name: 'Portfolio', role: 'Portfolio Manager', about: 'Approves the final rating' },
  ] },
];

export const STAGE_LIST = STAGES.flatMap((g) => g.items.map((s) => ({ ...s, group: g.group })));

/** Flatten a TradingAgents final state into the stage keys above. */
export function fromAgentState(state) {
  const inv = state.investment_debate_state ?? {};
  const risk = state.risk_debate_state ?? {};
  return {
    market_report: state.market_report,
    sentiment_report: state.sentiment_report,
    news_report: state.news_report,
    fundamentals_report: state.fundamentals_report,
    bull_history: inv.bull_history,
    bear_history: inv.bear_history,
    investment_plan: state.investment_plan,
    trader_investment_plan: state.trader_investment_plan,
    aggressive_history: risk.aggressive_history,
    neutral_history: risk.neutral_history,
    conservative_history: risk.conservative_history,
    final_trade_decision: state.final_trade_decision,
  };
}
