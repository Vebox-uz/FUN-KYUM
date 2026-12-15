export function useRegisterSW() {
  return { needRefresh: [false, () => undefined] as [boolean, (value: boolean) => void], updateServiceWorker: async () => undefined };
}
