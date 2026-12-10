param(
    [string]$Region,
    [string]$InstanceId,
    [switch]$Remote
)

$ErrorActionPreference = 'Stop'

function Invoke-Aws([string[]]$Arguments) {
    $result = & $script:AwsExecutable @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "AWS CLI command failed (exit code $LASTEXITCODE). Check the IAM permissions and region, then retry."
    }
    return $result
}

function Connect-AquaComputeAws {
    param([string]$TargetRegion, [string]$TargetInstanceId)
    $profileName = 'aquacompute-local'

    $script:AwsExecutable = (Get-Command aws.exe -ErrorAction SilentlyContinue).Source
    if (-not $script:AwsExecutable) {
        $candidate = Join-Path $env:LOCALAPPDATA 'Programs\Amazon\AWSCLIV2\aws.exe'
        if (Test-Path -LiteralPath $candidate) { $script:AwsExecutable = $candidate }
    }
    if (-not $script:AwsExecutable) {
        throw 'AWS CLI v2 is not installed. Install it from https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html and rerun this script.'
    }

    if (-not $TargetRegion) { $TargetRegion = Read-Host 'AWS region for the EC2 instance (for example, ap-south-1)' }
    if ($TargetRegion -notmatch '^[a-z]{2}(-[a-z]+)+-\d+$') { throw 'Enter a valid AWS region such as ap-south-1.' }
    if (-not $TargetInstanceId) { $TargetInstanceId = Read-Host 'Existing EC2 instance ID (i-...)' }
    if ($TargetInstanceId -notmatch '^i-[0-9a-fA-F]{8,17}$') { throw 'Enter a valid EC2 instance ID (i-...).' }

    # Save and restore the caller's AWS environment without ever printing it.
    $awsEnvironmentNames = @(
        'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN',
        'AWS_PROFILE', 'AWS_REGION', 'AWS_DEFAULT_REGION'
    )
    $originalAwsEnvironment = @{}
    foreach ($name in $awsEnvironmentNames) {
        $originalAwsEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    }

    # Do not let unrelated or stale access keys override the temporary login profile.
    $env:AWS_ACCESS_KEY_ID = $null
    $env:AWS_SECRET_ACCESS_KEY = $null
    $env:AWS_SESSION_TOKEN = $null
    $env:AWS_PROFILE = $profileName
    $env:AWS_REGION = $TargetRegion
    $env:AWS_DEFAULT_REGION = $TargetRegion

    try {
        Write-Host "Starting AWS browser sign-in for profile '$profileName'. Sign in as your dedicated IAM user in the browser; never enter your AWS password in this terminal or chat."
        $loginArguments = @('login', '--profile', $profileName, '--region', $TargetRegion)
        if ($Remote) {
            # Use this when a firewall or the browser host prevents the local OAuth callback.
            # The user enters the one-time authorization code directly into the terminal.
            $loginArguments += '--remote'
            Write-Host 'Using AWS remote browser sign-in. Enter the one-time authorization code only in this terminal; never send it in chat.'
        }
        $login = Invoke-Aws $loginArguments
        if ($login) { Write-Host ($login -join [Environment]::NewLine) }

        Write-Host 'Verifying AWS identity (only account number and IAM ARN are displayed)...'
        $identity = (Invoke-Aws @('sts', 'get-caller-identity', '--query', '[Account,Arn]', '--output', 'text')).Trim()
        if (-not $identity) { throw 'AWS did not return an identity.' }
        Write-Host "Authenticated identity: $identity"

        Write-Host "Checking EC2 instance $TargetInstanceId in $TargetRegion..."
        $instance = (Invoke-Aws @(
            'ec2', 'describe-instances', '--region', $TargetRegion,
            '--instance-ids', $TargetInstanceId,
            '--query', 'Reservations[0].Instances[0].[InstanceId,InstanceType,State.Name,Monitoring.State]',
            '--output', 'text'
        )).Trim()
        if (-not $instance -or $instance -match '^None') { throw 'The instance was not returned. Confirm its ID, region, and IAM access.' }
        Write-Host "EC2 instance: $instance"

        if ($instance -match '\sdisabled$') {
            Write-Host 'Enabling one-minute detailed monitoring for this instance. AWS charges for detailed CloudWatch metrics.'
            Invoke-Aws @('ec2', 'monitor-instances', '--region', $TargetRegion, '--instance-ids', $TargetInstanceId) | Out-Null
        }

        $end = [DateTime]::UtcNow
        $start = $end.AddMinutes(-20)
        $query = ConvertTo-Json -InputObject @(@{
            Id = 'cpu'
            MetricStat = @{
                Metric = @{
                    Namespace = 'AWS/EC2'
                    MetricName = 'CPUUtilization'
                    Dimensions = @(@{ Name = 'InstanceId'; Value = $TargetInstanceId })
                }
                Period = 60
                Stat = 'Average'
            }
            ReturnData = $true
        }) -Depth 8 -Compress
        $cloudWatch = Invoke-Aws @(
            'cloudwatch', 'get-metric-data', '--region', $TargetRegion,
            '--metric-data-queries', $query,
            '--start-time', $start.ToString('yyyy-MM-ddTHH:mm:ssZ'),
            '--end-time', $end.ToString('yyyy-MM-ddTHH:mm:ssZ'),
            '--query', 'MetricDataResults[0].[StatusCode,length(Values)]', '--output', 'text'
        )
        Write-Host "CloudWatch 60-second CPU query (status, datapoint count): $($cloudWatch -join ' ')"

        $envFile = Join-Path $PSScriptRoot '..\backend\.env'
        @(
            'APP_ENV=development'
            "AWS_REGION=$TargetRegion"
            "AWS_PROFILE=$profileName"
            "EC2_INSTANCE_ID=$TargetInstanceId"
            'POLLING_INTERVAL_SECONDS=60'
            'CLOUDWATCH_METRIC_PERIOD_SECONDS=60'
            'MAX_HISTORY_HOURS=168'
            'CLOUDWATCH_LOGS_ENABLED=false'
        ) | Set-Content -LiteralPath $envFile -Encoding utf8

        Write-Host "Wrote non-secret settings to $envFile. No long-lived AWS access keys are used."
        Write-Host 'Starting the local FastAPI backend on http://127.0.0.1:8000 with short-lived AWS login credentials...'
        $backendPath = (Resolve-Path (Join-Path $PSScriptRoot '..\backend')).Path
        Push-Location $backendPath
        try {
            & uv run --python 3.12 --with-requirements requirements.txt uvicorn app.main:app --host 127.0.0.1 --port 8000
        }
        finally {
            Pop-Location
        }
    }
    finally {
        foreach ($name in $awsEnvironmentNames) {
            [Environment]::SetEnvironmentVariable($name, $originalAwsEnvironment[$name], 'Process')
        }
        Remove-Variable AwsExecutable -Scope Script -ErrorAction SilentlyContinue
    }
}

Connect-AquaComputeAws -TargetRegion $Region -TargetInstanceId $InstanceId
