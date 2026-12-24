const words = {
  'zh-CN': ["人工客服","客服工单","检查客服权限","免费用户可就付款问题联系人工客服。付费订阅用户还可就其他问题联系人工客服。","请描述问题。请勿发送密码、银行卡号或健康信息。","提交客服工单","刷新工单","付款","技术问题","账户","其他","暂无工单。","工单已保存，回复将在此显示。","暂时无法连接客服，请重试。","新客服工单","启用浏览器通知","回复","保存","待处理","处理中","已回复","已解决","高","普通","低","客户","客服","工单已更新，请刷新后重试。","回复保存在此处。客户不会收到客服推送通知。","请求过多，请稍后重试。","无法验证权限。","优先级","状态","消息","通知已启用。","无法启用通知，新工单仍会显示在队列中。","我的工单","等待回复","已关闭","未读回复","新的客服工单","你","客户服务","在此写下回复","Request more scans"],
  sv: ['Mänsklig support', 'Supportärenden', 'Kontrollera supportåtkomst', 'Gratisanvändare kan få personlig support för betalningsärenden. Betalande kunder får även personlig support för andra ärenden.', 'Beskriv problemet. Skicka inte lösenord, kortnummer eller hälsouppgifter.', 'Skicka supportärende', 'Uppdatera ärenden', 'Betalning', 'Tekniskt fel', 'Konto', 'Annat', 'Inga ärenden.', 'Ärendet är sparat. Svaret visas här.', 'Supporten kunde inte nås. Försök igen.', 'Nya supportförfrågningar', 'Aktivera webbläsarnotiser', 'Svara', 'Spara', 'Öppet', 'Pågår', 'Besvarat', 'Löst', 'Hög', 'Normal', 'Låg', 'Kund', 'Support', 'Ärendet ändrades. Uppdatera innan du försöker igen.', 'Supportsvar sparas här. Inga pushnotiser skickas till kunder.', 'Du har skickat för många förfrågningar. Vänta och försök igen.', 'Behörigheten kunde inte verifieras.', 'Prioritet', 'Status', 'Meddelande', 'Notiser är aktiverade.', 'Notiser kunde inte aktiveras. Kön visar fortfarande nya ärenden.', 'Mina ärenden', 'Väntar på svar', 'Avslutat', 'olästa svar', 'Nytt supportärende', 'Du', 'Kundtjänst', 'Skriv ditt svar här', 'Request more scans'],
  en: ['Human support', 'Support tickets', 'Check support access', 'Free users can receive human support for billing. Paid subscribers can also receive human support for other issues.', 'Describe the issue. Do not send passwords, card numbers or health information.', 'Send support request', 'Refresh tickets', 'Payment', 'Technical issue', 'Account', 'Other', 'No tickets.', 'Your request is saved. The reply will appear here.', 'Support is unavailable. Please try again.', 'New support requests', 'Enable browser notifications', 'Reply', 'Save', 'Open', 'In progress', 'Answered', 'Resolved', 'High', 'Normal', 'Low', 'Customer', 'Support', 'The ticket changed. Refresh before trying again.', 'Support updates appear here. Notifications require this view to be open. No response time is promised.', 'Too many requests. Wait and try again.', 'Access could not be verified.', 'Priority', 'Status', 'Message', 'Notifications are enabled.', 'Notifications could not be enabled. New requests still appear in the queue.', 'My requests', 'Waiting for a reply', 'Closed', 'unread replies', 'New support request', 'You', 'Customer service', 'Write your reply here', 'Request more scans'],
  es: ['Asistencia humana', 'Solicitudes de asistencia', 'Comprobar acceso', 'Los usuarios gratuitos pueden recibir asistencia humana para pagos. Los suscriptores de pago también reciben asistencia para otros asuntos.', 'Describe el problema. No envíes contraseñas, números de tarjeta ni datos de salud.', 'Enviar solicitud', 'Actualizar solicitudes', 'Pago', 'Problema técnico', 'Cuenta', 'Otro', 'No hay solicitudes.', 'Solicitud guardada. La respuesta aparecerá aquí.', 'La asistencia no está disponible. Inténtalo de nuevo.', 'Nuevas solicitudes', 'Activar notificaciones del navegador', 'Responder', 'Guardar', 'Abierta', 'En curso', 'Respondida', 'Resuelta', 'Alta', 'Normal', 'Baja', 'Cliente', 'Asistencia', 'La solicitud ha cambiado. Actualiza antes de reintentar.', 'Las respuestas aparecen aquí. Las notificaciones requieren esta vista abierta. No se promete un plazo de respuesta.', 'Demasiadas solicitudes. Espera y vuelve a intentarlo.', 'No se pudo verificar el acceso.', 'Prioridad', 'Estado', 'Mensaje', 'Notificaciones activadas.', 'No se pudieron activar las notificaciones. Las solicitudes nuevas siguen visibles en la cola.', 'Mis solicitudes', 'Esperando respuesta', 'Cerrada', 'respuestas no leídas', 'Nueva solicitud', 'Tú', 'Atención al cliente', 'Escribe tu respuesta aquí', 'Request more scans'],
  ar: ['الدعم البشري', 'طلبات الدعم', 'التحقق من إمكانية الدعم', 'يمكن للمستخدمين المجانيين الحصول على الدعم البشري لمشكلات الدفع. ويمكن للمشتركين المدفوعين الحصول على الدعم البشري للمشكلات الأخرى أيضًا.', 'اشرح المشكلة. لا ترسل كلمات المرور أو أرقام البطاقات أو بيانات صحية.', 'إرسال طلب دعم', 'تحديث الطلبات', 'دفع', 'مشكلة تقنية', 'حساب', 'أخرى', 'لا توجد طلبات.', 'تم حفظ الطلب. سيظهر الرد هنا.', 'الدعم غير متاح الآن. حاول مجددًا.', 'طلبات دعم جديدة', 'تفعيل إشعارات المتصفح', 'رد', 'حفظ', 'مفتوح', 'قيد المعالجة', 'تم الرد', 'تم الحل', 'عالية', 'عادية', 'منخفضة', 'العميل', 'الدعم', 'تم تغيير الطلب. حدّث الصفحة قبل المحاولة.', 'تظهر التحديثات هنا. تتطلب الإشعارات بقاء هذه الصفحة مفتوحة. لا نعد بوقت محدد للرد.', 'طلبات كثيرة. انتظر ثم حاول مجددًا.', 'تعذر التحقق من الصلاحية.', 'الأولوية', 'الحالة', 'الرسالة', 'تم تفعيل الإشعارات.', 'تعذر تفعيل الإشعارات. تظل الطلبات الجديدة ظاهرة في قائمة الانتظار.', 'طلباتي', 'بانتظار الرد', 'مغلق', 'ردود غير مقروءة', 'طلب دعم جديد', 'أنت', 'خدمة العملاء', 'اكتب ردك هنا', 'Request more scans'],
}
const keys = ['title','adminTitle','check','policy','placeholder','create','refresh','billing','technical','account','other','empty','saved','error','pending','enableNotifications','reply','save','open','in_progress','answered','resolved','high','normal','low','customer','support','conflict','notice','limited','forbidden','priority','status','message','notificationsEnabled','notificationsDenied','myTickets','waitingReply','closed','unread','newTicket','you','agent','replyPlaceholder','request_more_scans']
const customerView = {
  en: {
    customerTitle: 'Customer support',
    you: 'You',
    agent: 'Customer support',
    waitingTab: 'Waiting',
    repliedTab: 'Replied',
    generalSupport: 'General support',
    sendMessage: 'Send message',
    writeHere: 'Write here...',
    waitingForReply: 'Waiting for a reply',
    emptyFilter: 'No requests here.',
    olderRequests: 'Older requests',
    messageLabel: 'Write your message',
  },
  sv: {
    customerTitle: 'Kundtjänst',
    waitingTab: 'Väntar',
    repliedTab: 'Besvarade',
    generalSupport: 'Allmän support',
    sendMessage: 'Skicka meddelande',
    writeHere: 'Skriv här...',
    waitingForReply: 'Väntar på svar',
    emptyFilter: 'Inga ärenden här.',
    olderRequests: 'Äldre ärenden',
    messageLabel: 'Skriv ditt meddelande',
  },
  es: {
    customerTitle: 'Atención al cliente',
    waitingTab: 'En espera',
    repliedTab: 'Respondidas',
    generalSupport: 'Soporte general',
    sendMessage: 'Enviar mensaje',
    writeHere: 'Escribe aquí...',
    waitingForReply: 'Esperando respuesta',
    emptyFilter: 'No hay solicitudes aquí.',
    olderRequests: 'Solicitudes anteriores',
    messageLabel: 'Escribe tu mensaje',
  },
  ar: {
    customerTitle: 'خدمة العملاء',
    waitingTab: 'قيد الانتظار',
    repliedTab: 'تم الرد',
    generalSupport: 'الدعم العام',
    sendMessage: 'إرسال رسالة',
    writeHere: 'اكتب هنا...',
    waitingForReply: 'بانتظار الرد',
    emptyFilter: 'لا توجد طلبات هنا.',
    olderRequests: 'طلبات أقدم',
    messageLabel: 'اكتب رسالتك',
  },
  'zh-CN': {
    customerTitle: '客户支持',
    waitingTab: '等待中',
    repliedTab: '已回复',
    generalSupport: '综合支持',
    sendMessage: '发送消息',
    writeHere: '在此输入...',
    waitingForReply: '等待回复',
    emptyFilter: '这里没有请求。',
    olderRequests: '更早的请求',
    messageLabel: '写下你的消息',
  },
}

export function supportChrome(language) {
  const values = words[language] || words.en
  return {
    ...Object.fromEntries(keys.map((key, index) => [key, values[index]])),
    ...(customerView[language] || customerView.en),
  }
}
