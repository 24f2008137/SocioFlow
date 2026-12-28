using System.Net;
using System.Net.Mail;
using System.Text;
using System.Text.RegularExpressions;

public class EmailSender(IConfiguration cfg, ILogger<EmailSender> log, IHostEnvironment env)
{
    public bool Configured => !string.IsNullOrWhiteSpace(cfg["Smtp:Host"]);

    // true ONLY in Development when SMTP is not configured
    public bool ShowDevLinks => !Configured && env.IsDevelopment();

    public async Task SendAsync(string to, string subject, string html, string? fallbackLink)
    {
        if (!Configured)
        {
            if (env.IsDevelopment() && fallbackLink is not null)
            {
                log.LogWarning("DEV EMAIL (no SMTP set) to {To} - {Subject}: {Link}", to, subject, fallbackLink);
            }
            else
            {
                log.LogError("EMAIL NOT SENT to {To} ({Subject}): SMTP is not configured.", to, subject);
            }
            return;
        }

        var host = cfg["Smtp:Host"]!;
        var port = int.TryParse(cfg["Smtp:Port"], out var p) ? p : 587;
        var user = cfg["Smtp:User"];
        var pass = cfg["Smtp:Pass"]?.Replace(" ", "");
        var from = cfg["Smtp:From"] ?? user ?? "no-reply@localhost";
        var fromName = cfg["Smtp:FromName"] ?? "SocioFlow";

        var innerHtml = html.Replace("<a href=", "<a style=\"color:#4f46e5;font-weight:bold;\" href=");
        var htmlDoc = $"""
            <!doctype html>
            <html>
            <body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1a1d21;">
              <div style="max-width:520px;margin:32px auto;background:#ffffff;border-radius:10px;padding:32px;border:1px solid #e5e7eb;">
                <h2 style="margin:0 0 20px;color:#4f46e5;font-size:24px;">SocioFlow</h2>
                <div style="font-size:15px;line-height:1.6;color:#374151;">{innerHtml}</div>
                <hr style="border:none;border-top:1px solid #e5e7eb;margin:28px 0 16px;">
                <p style="font-size:12px;color:#9ca3af;margin:0;">If you did not request this email, you can safely ignore it.</p>
              </div>
            </body>
            </html>
            """;

        var plainText = WebUtility.HtmlDecode(Regex.Replace(html, "<[^>]*>", " "));
        plainText = Regex.Replace(plainText, @"\s+", " ").Trim() + "\n";

        try
        {
            using var msg = new MailMessage
            {
                From = new MailAddress(from, fromName),
                Subject = subject,
                Body = plainText,
                IsBodyHtml = false
            };
            msg.To.Add(to);
            msg.AlternateViews.Add(AlternateView.CreateAlternateViewFromString(htmlDoc, Encoding.UTF8, "text/html"));

            using var smtp = new SmtpClient(host, port)
            {
                DeliveryMethod = SmtpDeliveryMethod.Network,
                EnableSsl = true,
                Timeout = 20000
            };
            if (!string.IsNullOrEmpty(user))
                smtp.Credentials = new NetworkCredential(user, pass);

            await smtp.SendMailAsync(msg);
            log.LogInformation("REAL EMAIL SENT to {To} via {Host} ({Subject})", to, host, subject);
        }
        catch (Exception ex)
        {
            log.LogError(ex, "REAL EMAIL FAILED to {To} via {Host}:{Port}. Check Smtp:User and Smtp:Pass (16-char Google App Password).", to, host, port);
        }
    }
}