export interface EstimateRequest {
  title: string;
  description: string;
  project: string;
}

export interface EstimateDetails {
  ensemble_story_points: number;
  random_forest: number;
  xgboost: number | null;
  rf_weight: number;
  boost_weight: number;
  embedding_model: string;
  embedding_dimensions: number;
  target_mode: string;
}

export interface EstimateResponse {
  story_points: number;
  details: EstimateDetails;
}

export interface EstimateResult {
  data: EstimateResponse;
  processTimeMs: string | null;
}
