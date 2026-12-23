export interface IInitRequest {
  id: number;
  type: 'init';
  instrumentCount: number;
  seed: number;
}

export interface IGenerateBatchRequest {
  id: number;
  type: 'generateBatch';
  size: number;
}

export type ProducerWorkerRequest = IInitRequest | IGenerateBatchRequest;

export interface IReadyResponse {
  id: number;
  type: 'ready';
}

export interface IBatchResponse {
  id: number;
  type: 'batch';
  data: Int32Array;
}

export interface IErrorResponse {
  id: number;
  type: 'error';
  message: string;
}

export type ProducerWorkerResponse = IReadyResponse | IBatchResponse | IErrorResponse;
