// Hand-translated from FRONTEND_CONTRACT.md. Decision-specific labels
// stay as bare strings — the architect invents the vocabulary, the
// frontend never enumerates it. Nullables from §11 are marked optional.

export type AxisType =
  | "continuous"
  | "ordinal"
  | "categorical"
  | "boolean";
export type AxisDist =
  | "lognormal"
  | "normal"
  | "beta"
  | "categorical"
  | "uniform"
  | "bernoulli";
export type ActionType =
  | "persuade"
  | "broadcast"
  | "research"
  | "reconsider"
  | "hold";
export type RiskLevel = "high" | "med" | "low";

export interface Community {
  name: string;
  rough_share: number;
  ideology: string;
}

export interface Axis {
  name: string;
  type: AxisType;
  dist: AxisDist;
  params: Record<string, unknown>;
  by_community?: Record<string, Record<string, unknown>>;
  rationale?: string;
}

export interface Correlation {
  a: string;
  b: string;
  rho: number;
  rationale?: string;
}

export interface RecipeVariant {
  name: string;
  decision_text: string;
  world_params: Record<string, unknown>;
  available_choices: string[];
}

export interface Recipe {
  decision: string;
  decision_type: string;
  communities: Community[];
  axes: Axis[];
  correlations?: Correlation[];
  backstory_hooks?: string[];
  position_space: string[];
  fate_buckets: string[];
  position_to_fate: Record<string, string>;
  loss_fate: string; // may be ""
  variants: RecipeVariant[];
}

export interface AxisStatNumeric {
  n: number;
  mean: number;
  stdev: number;
  min: number;
  max: number;
  coef_of_variation: number;
  spread: boolean;
}

export interface AxisStatCategorical {
  distinct: number;
  top: { value: string | boolean; count: number }[];
  spread: boolean;
}

export type AxisStat = AxisStatNumeric | AxisStatCategorical;

export interface PopulationDiversity {
  n: number;
  communities_populated: number;
  community_counts: Record<string, number>;
  unique_backstory_hooks: number;
  unique_backstory_ratio: number;
  axis_stats: Record<string, AxisStat>;
  flags?: string[];
}

export type AxisValue = number | string | boolean | null;

export interface EconomicsFactsDerivedPlan {
  price_usd_per_mo?: number;
  cap_M_tokens?: number;
  available_in_this_variant?: boolean;
  fits_your_demand?: boolean;
  utilization_pct?: number;
  monthly_overage_M?: number;
  fits_your_budget?: boolean;
  stretches_budget_x?: number;
  [k: string]: unknown;
}

export interface EconomicsFactsDerived {
  your_demand_M_tokens?: number;
  your_budget_usd?: number;
  plans_compared?: Record<string, EconomicsFactsDerivedPlan>;
  [k: string]: unknown;
}

export interface EconomicsFacts {
  your_community: string;
  your_characteristics: Record<string, AxisValue>;
  world_under_this_variant: Record<string, unknown>;
  derived?: EconomicsFactsDerived;
}

export interface Agent {
  id: number;
  community: string;
  axis_values: Record<string, AxisValue>;
  backstory_hook: string;
  economics_facts: EconomicsFacts;
}

export interface Position {
  agent_id: number;
  choice: string;
  confidence: number;
}

export interface DecideActionArgs {
  argument?: string;
  question?: string;
  target_id?: number | string;
  [k: string]: unknown;
}

export interface Decision {
  agent_id: number;
  action: ActionType | string;
  args: DecideActionArgs;
  position: { choice: string; confidence: number };
  reasoning?: string;
}

export interface Message {
  from: number;
  to: number;
  community: string | null;
  content: string;
}

export interface Round {
  index: number;
  decisions: Decision[];
  messages: Message[];
  positions_by_id: Position[];
}

export interface VariantMeta {
  variant: string;
  decision_text: string;
  world_params: Record<string, unknown>;
  available_choices: string[];
  position_space: string[];
  fate_buckets: string[];
  position_to_fate: Record<string, string>;
  loss_fate: string;
  decision_type: string;
  decision: string;
  n: number;
  rounds: number;
}

export interface VerdictSegment {
  name: string;
  risk: RiskLevel | string;
  summary: string;
}

export interface Verdict {
  segments: VerdictSegment[];
  emergent_insight: string;
  killlist: string[];
  fate_breakdown: Record<string, number>;
}

export interface VerdictError {
  error: string;
}

export type VariantVerdict = Verdict | VerdictError | null;

export interface Variant {
  meta: VariantMeta;
  agents: Agent[];
  rounds: Round[];
  positions_by_round: Position[][];
  verdict: VariantVerdict;
}

export interface NamedMover {
  agent_id: number;
  community: string;
  axes_summary: Record<string, AxisValue>;
  backstory: string;
  before_choice: string;
  after_choice: string;
  before_fate: string;
  after_fate: string;
}

export interface SegmentMovement {
  community: string;
  movements: Record<string, number>;
}

export interface Delta {
  from: string;
  to: string;
  baseline_fates: Record<string, number>;
  variant_fates: Record<string, number>;
  fate_delta: Record<string, number>;
  loss_fate: string;
  net_loss_delta: number | null;
  segment_movements: SegmentMovement[];
  named_movers: NamedMover[];
}

export interface FinalRecommendation {
  pick: string;
  action: "ship" | "hold" | "kill" | string;
  headline: string;
  rationale: string;
  tradeoffs_accepted?: string[];
  risks_accepted?: string[];
  do_not_ship?: string;
  killer_quote?: string;
  confidence: "high" | "medium" | string;
  expected_fate_breakdown?: Record<string, number>;
  baseline?: string;
  is_baseline?: boolean;
}

export interface FinalRecommendationError {
  error: string;
  raw?: unknown;
}

export type FinalRecommendationValue =
  | FinalRecommendation
  | FinalRecommendationError
  | null
  | undefined;

export interface Trace {
  decision: string;
  elapsed_seconds?: number;
  gemini_calls?: number;
  gemini_decide_calls?: number;
  gemini_search_calls?: number;
  recipe: Recipe;
  recipe_validation_issues?: string[];
  population_diversity: PopulationDiversity;
  variants: Variant[];
  deltas: Delta[];
  final_recommendation?: FinalRecommendationValue;
  [k: string]: unknown; // additive-tolerant for future keys
}

export function isFinalRecError(
  r: FinalRecommendationValue,
): r is FinalRecommendationError {
  return !!r && typeof r === "object" && "error" in r && !("pick" in r);
}

export function isFinalRecFull(
  r: FinalRecommendationValue,
): r is FinalRecommendation {
  return !!r && typeof r === "object" && "pick" in r;
}

export function isVerdictError(v: VariantVerdict): v is VerdictError {
  return !!v && typeof v === "object" && "error" in v && !("segments" in v);
}

export function isVerdictFull(v: VariantVerdict): v is Verdict {
  return !!v && typeof v === "object" && "segments" in v;
}
