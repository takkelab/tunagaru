// 時刻のポート。domain は時刻を扱わないので、app がここから取って引数で渡す
export interface Clock {
  now(): Date;
}
