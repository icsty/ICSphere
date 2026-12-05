declare module 'web-push' {
  type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } }
  type Options = {
    vapidDetails: { subject: string; publicKey: string; privateKey: string }
    TTL: number
    timeout: number
    topic: string
  }

  const webPush: {
    sendNotification(subscription: Subscription, payload: string, options: Options): Promise<unknown>
  }
  export default webPush
}
