export interface AudioServiceHealth {
  status: "ok";
  storage_writable: boolean;
}

export interface AudioServiceClient {
  checkHealth(): Promise<AudioServiceHealth>;
}
