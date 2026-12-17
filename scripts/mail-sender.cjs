function mailSender(owner, apiKey, from) {
  return async code => {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [owner], subject: 'Вход в редактор Duck Places',
        text: 'Ваш код для входа в Duck Places\n\n' + code +
          '\n\nКод действует 10 минут. Никому его не передавайте. Если вы не запрашивали вход, проигнорируйте это письмо.'
      })
    });
    if (!result.ok) throw new Error('Mail service error');
  };
}

module.exports = { mailSender };
