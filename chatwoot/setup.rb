# Runs once before Chatwoot starts (docker compose service chatwoot-setup), after the database is
# prepared. Creates or updates the admin, the WhatsApp inbox, the labels and the bot. Safe to run
# again: everything is looked up first. The tokens come from the environment, so n8n and Chatwoot
# share them without anything being printed.

REQUIRED = %w[
  CHATWOOT_ADMIN_EMAIL CHATWOOT_ADMIN_PASSWORD CHATWOOT_API_TOKEN CHATWOOT_BOT_TOKEN
  CHATWOOT_INBOX_IDENTIFIER CHATWOOT_WEBHOOK_TOKEN CHATWOOT_WEBHOOK_URL
].freeze
LABELS = {
  'lead' => ['#F59E0B', 'A number with no BARZ account'],
  'artist' => ['#22C55E', 'A linked BARZ artist, served by the bot'],
  'human' => ['#EF4444', 'A person is answering; the bot is silent until this is resolved']
}.freeze

missing = REQUIRED.select { |name| ENV[name].to_s.empty? }
abort "chatwoot-setup: set these in .env first (see .env.example): #{missing.join(' ')}" if missing.any?

ActiveRecord::Base.transaction do
  account = Account.first || Account.create!(name: 'BARZ AI')

  admin = User.find_or_initialize_by(email: ENV.fetch('CHATWOOT_ADMIN_EMAIL').downcase)
  admin.name = 'BARZ Team' if admin.name.blank?
  if admin.new_record? || !admin.valid_password?(ENV.fetch('CHATWOOT_ADMIN_PASSWORD'))
    admin.password = ENV.fetch('CHATWOOT_ADMIN_PASSWORD')
  end
  admin.skip_confirmation!
  admin.save!
  AccountUser.find_or_create_by!(account: account, user: admin) { |member| member.role = :administrator }
  admin.access_token.update!(token: ENV.fetch('CHATWOOT_API_TOKEN'))

  inbox = account.inboxes.find_by(name: 'WhatsApp', channel_type: 'Channel::Api') ||
          Inbox.create!(account: account, name: 'WhatsApp', channel: Channel::Api.create!(account: account))
  inbox.channel.update!(
    identifier: ENV.fetch('CHATWOOT_INBOX_IDENTIFIER'),
    webhook_url: "#{ENV.fetch('CHATWOOT_WEBHOOK_URL')}?token=#{ENV.fetch('CHATWOOT_WEBHOOK_TOKEN')}"
  )
  # One conversation per WhatsApp chat. Auto-assignment stays off: an assignee silences the bot.
  inbox.update!(lock_to_single_conversation: true, enable_auto_assignment: false)
  InboxMember.find_or_create_by!(inbox: inbox, user: admin)

  LABELS.each do |title, (color, description)|
    label = account.labels.find_or_initialize_by(title: title)
    label.update!(color: color, description: description, show_on_sidebar: true)
  end

  bot = AgentBot.find_or_create_by!(account: account, name: 'BARZ bot')
  bot.access_token.update!(token: ENV.fetch('CHATWOOT_BOT_TOKEN'))
end

# A fresh database asks for a first account in the browser; the admin above replaces that step.
Redis::Alfred.delete(Redis::Alfred::CHATWOOT_INSTALLATION_ONBOARDING)
puts 'chatwoot-setup: admin, WhatsApp inbox, labels and bot are ready'
