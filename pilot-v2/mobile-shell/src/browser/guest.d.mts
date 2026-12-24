type Label = Readonly<{name:string; description:string}>;
export function validateGuestItem(input:unknown): Readonly<{
  stateVersion:number; labels:Readonly<{RU:Label; EN:Label}>
}>;
