def runCmd(String cmd) {
  if (isUnix()) {
    sh cmd
  } else {
    bat cmd
  }
}

pipeline {
  agent any

  parameters {
    booleanParam(name: 'RUN_DOCKER_BUILD', defaultValue: true, description: 'Build Frontend & Backend Docker images')
    booleanParam(name: 'ARCHIVE_DOCKER_ARTIFACTS', defaultValue: true, description: 'Export and archive tagged Docker image tarballs as Jenkins artifacts')
    booleanParam(name: 'PREPARE_CD_RELEASE', defaultValue: false, description: 'Wait for manual team approval for production release readiness')
  }

  options {
    timestamps()
    disableConcurrentBuilds()
    timeout(time: 30, unit: 'MINUTES')
  }

  stages {
    stage('Environment Check') {
      steps {
        script {
          runCmd('node -v && npm -v')
        }
      }
    }

    stage('Frontend: Install') {
      steps {
        script {
          runCmd('npm ci')
        }
      }
    }

    stage('Frontend: TypeCheck') {
      steps {
        script {
          runCmd('npm run lint')
        }
      }
    }

    stage('Frontend: Unit Tests') {
      steps {
        script {
          runCmd('npx tsx --test src/domain/serveqrLogic.test.ts src/services/mappers.test.ts src/hooks/usePwaInstall.test.ts src/services/cartRealtimeSync.test.ts src/services/guestSessionPersistence.test.ts')
        }
      }
    }

    stage('Frontend: Build') {
      steps {
        script {
          runCmd('npm run build')
        }
      }
    }

    stage('Backend: Install') {
      steps {
        dir('backend') {
          script {
            runCmd('npm ci')
          }
        }
      }
    }

    stage('Backend: Prepare Test Env & Prisma') {
      steps {
        dir('backend') {
          script {
            if (!fileExists('.env')) {
              writeFile file: '.env', text: readFile('.env.example')
            }
            runCmd('npx prisma validate')
            runCmd('npx prisma generate')
          }
        }
      }
    }

    stage('Backend: TypeCheck') {
      steps {
        dir('backend') {
          script {
            runCmd('npx tsc --noEmit')
          }
        }
      }
    }

    stage('Backend: Vitest') {
      steps {
        dir('backend') {
          script {
            runCmd('npm test')
          }
        }
      }
    }

    stage('Backend: Build') {
      steps {
        dir('backend') {
          script {
            runCmd('npm run build')
          }
        }
      }
    }

    stage('Docker: Build Images') {
      when {
        expression { return params.RUN_DOCKER_BUILD != false }
      }
      steps {
        script {
          runCmd("docker build -t serveqr-backend:${env.BUILD_NUMBER} -t serveqr-backend:latest ./backend")
          runCmd("docker build -t serveqr-frontend:${env.BUILD_NUMBER} -t serveqr-frontend:latest -f Dockerfile.frontend .")
        }
      }
    }

    stage('CD: Archive Docker Artifacts') {
      when {
        expression { return params.RUN_DOCKER_BUILD != false && params.ARCHIVE_DOCKER_ARTIFACTS != false }
      }
      steps {
        script {
          writeFile file: 'artifacts/.keep', text: ''
          runCmd("docker save -o artifacts/serveqr-backend-${env.BUILD_NUMBER}.tar serveqr-backend:${env.BUILD_NUMBER}")
          runCmd("docker save -o artifacts/serveqr-frontend-${env.BUILD_NUMBER}.tar serveqr-frontend:${env.BUILD_NUMBER}")
          archiveArtifacts artifacts: 'artifacts/*.tar', fingerprint: true
        }
      }
    }

    stage('CD: Manual Production Gate') {
      when {
        expression { return params.PREPARE_CD_RELEASE == true }
      }
      steps {
        timeout(time: 10, unit: 'MINUTES') {
          input message: 'Approve Production Release? (Deployment remains manual under team responsibility)', ok: 'Approve Release'
        }
        echo "Release #${env.BUILD_NUMBER} approved. Production deployment remains manual."
      }
    }
  }

  post {
    success {
      echo 'ServeQR CI/CD Pipeline succeeded.'
    }
    failure {
      echo 'ServeQR CI/CD Pipeline failed. Check the failing stage logs above.'
    }
  }
}
