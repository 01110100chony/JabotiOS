// Synthetic keys used exclusively inside the isolated test process.
process.env.INVITATION_DELIVERY_KEY_ID = "test";
process.env.INVITATION_DELIVERY_KEYS = JSON.stringify({
  test: {
    key: Buffer.alloc(32, 7).toString("base64"),
    decryptUntil: "2099-01-01T00:00:00.000Z",
  },
});
